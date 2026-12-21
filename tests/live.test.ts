// The plugin against a real Plex Media Server: what no pretend server can say. Skipped unless a server is named:
//
//   dev/plex-up.sh
//   PLEX_URL=http://127.0.0.1:32401 bun test tests/live.test.ts
//
// It writes marks and places of the server it is given, and takes them back: use the one made for it. That server
// belongs to no account, so a sign-in and the pictures' token are not tried here; for a server of an account give its
// token in PLEX_TOKEN. plex.tv is asked for one thing, a code nobody types.

import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { startPlugin } from '@frameplayer/plugin/test';
import { cardsIn, titles, type Run } from './fake-plex';

const URL_ = process.env.PLEX_URL?.replace(/\/+$/, '');
const TOKEN = process.env.PLEX_TOKEN ?? 'none';
const live = URL_ ? describe : describe.skip;
const LONG = 30_000;

const CAPABILITIES = {
  video: ['h264', 'hevc', 'av1', 'vp9', 'mpeg4', 'mpeg2video'], audio: ['aac', 'opus', 'flac', 'ac3', 'eac3', 'dts', 'truehd', 'mp3', 'vorbis'],
  containers: ['mkv', 'mp4', 'webm', 'ts'], streams: ['hls'], hdr: ['hdr10', 'hlg'], subtitles: ['srt', 'ass', 'vtt', 'pgs'], maxResolution: { width: 8192, height: 4320 },
};

live('a real server', () => {
  let serverId = '';
  let run: Run;
  let movies: any;
  let shows: any;
  let films: any[] = [];

  const server = async (path: string, method = 'GET') => {
    const answer = await fetch(URL_ + path, { method, headers: { Accept: 'application/json', 'X-Plex-Token': TOKEN, 'X-Plex-Client-Identifier': 'frameplayer-live-test' } });
    const text = await answer.text();
    if (!answer.ok) throw new Error(`${path}: ${answer.status} ${text.slice(0, 200)}`);
    return text.startsWith('{') ? JSON.parse(text).MediaContainer : null;
  };
  const itemOf = async (id: string) => (await server(`/library/metadata/${id}`)).Metadata[0];
  const unmark = (id: string) => server(`/:/unscrobble?identifier=com.plexapp.plugins.library&key=${id}`, 'PUT');
  const start = (prefs: Record<string, unknown> = {}) =>
    startPlugin({
      fetch: (url, init) => fetch(url, init), origins: [new URL(URL_!).origin], capabilities: CAPABILITIES, secrets: { account: 'none', token: TOKEN },
      storage: { account: { userName: 'live', server: { address: URL_, serverId, serverName: 'live', local: true } }, clientId: 'frameplayer-live-test', prefs },
    });

  beforeAll(async () => {
    serverId = (await server('/identity')).machineIdentifier;
    const all = (await server('/library/sections/all')).Directory;
    movies = all.find((l: any) => l.type === 'movie');
    shows = all.find((l: any) => l.type === 'show');
    films = (await server(`/library/sections/${movies.key}/all?sort=titleSort`)).Metadata;
    run = await start();
  });
  afterAll(async () => {
    await run?.stop();
  });

  async function library(name: string) {
    const page = await run.mount();
    await page.press(await run.until(() => cardsIn(page.find('shelf', run.strings['tab.libraries'])).find((c) => c.props.title === name), { timeout: LONG }));
    await run.until(() => cardsIn(page.find('grid', name)).length, { timeout: LONG });
    return page;
  }

  test('the home page and a library, sorted and filtered', async () => {
    const home = await run.mount();
    const tile = await run.until(() => cardsIn(home.find('shelf', run.strings['tab.libraries'])).find((c) => c.props.title === movies.title), { timeout: LONG });
    const picture = await fetch(tile.props.image);
    expect(picture.status).toBe(200);
    expect(picture.headers.get('content-type')).toStartWith('image/');
    await picture.arrayBuffer();
    const page = await library(movies.title);
    const s = run.strings;
    const shown = () => titles(page.find('grid', movies.title));
    expect(shown()).toEqual(films.map((f) => f.title));
    await server(`/:/scrobble?identifier=com.plexapp.plugins.library&key=${films[0].ratingKey}`, 'PUT');
    try {
      await page.toggle(page.find('switch', s['library.unwatched']), true);
      const left = (await server(`/library/sections/${movies.key}/all`)).Metadata.filter((f: any) => !f.viewCount).length;
      await run.until(() => shown().length === left, { timeout: LONG });
      expect(shown()).not.toContain(films[0].title);
    } finally {
      await unmark(films[0].ratingKey);
      await page.toggle(page.find('switch', s['library.unwatched']), false);
    }
    const genres = page.query('select', s['library.genre'])?.props.choices ?? [];
    if (genres.length > 1) {
      await page.choose(page.find('select', s['library.genre']), genres[1].value);
      await run.until(() => shown().length && !page.busy, { timeout: LONG });
      expect(shown().length).toBeLessThanOrEqual(films.length);
    }
    expect(run.errors).toEqual([]);
  }, LONG);

  test('shows without an episode left are gone from the unwatched ones', async () => {
    const all = (await server(`/library/sections/${shows.key}/all`)).Metadata;
    const mark = (how: string) => server(`/:/${how}?identifier=com.plexapp.plugins.library&key=${all[0].ratingKey}`, 'PUT');
    await mark('scrobble');
    try {
      const page = await library(shows.title);
      await page.toggle(page.find('switch', run.strings['library.unwatched']), true);
      await run.until(() => !page.busy && !titles(page.query('grid') ?? ({ kids: [] } as any)).includes(all[0].title), { timeout: LONG });
      await page.toggle(page.find('switch', run.strings['library.unwatched']), false);
      await page.unmount();
    } finally {
      await mark('unscrobble');
    }
  }, LONG);

  test('a show with its seasons and episodes, a search, and a person', async () => {
    const [show] = (await server(`/library/sections/${shows.key}/all`)).Metadata;
    const page = await run.mount({ kind: 'search', query: show.title });
    await page.press(await run.until(() => page.find('card', { id: show.ratingKey }), { timeout: LONG }));
    await run.until(() => cardsIn(page.find('list', run.strings['series.episodes'])).length, { timeout: LONG });
    const credited = (await Promise.all(films.map((f) => itemOf(f.ratingKey)))).find((f) => f.Role?.length);
    if (credited) {
      const title = await run.mount({ kind: 'search', query: credited.title });
      await title.press(await run.until(() => title.find('card', { id: credited.ratingKey }), { timeout: LONG }));
      const cast = await run.until(() => title.find('shelf', run.strings['title.cast']), { timeout: LONG });
      await title.press(cardsIn(cast)[0]);
      await run.until(() => title.find('card', { id: credited.ratingKey }), { timeout: LONG });
    }
    expect(run.errors).toEqual([]);
  }, LONG);

  test("a card's menu marks a film and forgets where one was left, and the row of what goes on follows", async () => {
    const id = films[0].ratingKey;
    await unmark(id);
    try {
      await server(`/:/progress?identifier=com.plexapp.plugins.library&key=${id}&time=120000&state=stopped`);
      const page = await run.mount();
      const card = () => cardsIn(page.find('shelf', run.strings['home.continue'])).find((c) => c.props.id === id);
      await page.menu((await run.until(card, { timeout: LONG }))!, 'unwatched');
      await run.until(() => !page.query('shelf', run.strings['home.continue']) || !card(), { timeout: LONG });
      expect((await itemOf(id)).viewOffset).toBeUndefined();
      await page.unmount();
      // The filters another test set are kept for the library: its cards are looked at in a search.
      const grid = await run.mount({ kind: 'search', query: films[0].title });
      await run.until(() => grid.find('card', { id }), { timeout: LONG });
      await grid.menu(grid.find('card', { id }), 'watched');
      await run.until(() => grid.find('card', { id }).props.watched === true, { timeout: LONG });
      expect((await itemOf(id)).viewCount).toBe(1);
      await grid.menu(grid.find('card', { id }), 'unwatched');
      await run.until(() => !grid.find('card', { id }).props.watched, { timeout: LONG });
      expect((await itemOf(id)).viewCount).toBeUndefined();
    } finally {
      await unmark(id);
    }
  }, LONG);

  test('a film is the file itself, and the server gives its bytes', async () => {
    const film = await run.open({ key: films[0].ratingKey, source: serverId });
    expect(film?.refused, JSON.stringify(film)).toBeUndefined();
    const answer = await fetch(film!.url!, { headers: { ...film!.headers, Range: 'bytes=0-99' } });
    expect(answer.status).toBe(206);
    expect((await answer.arrayBuffer()).byteLength).toBe(100);
    for (const sub of film!.subtitles ?? []) expect((await fetch(sub.url, { headers: film!.headers })).status).toBe(200);
  }, LONG);

  test('under a limit it is a stream the server makes, whose first piece comes', async () => {
    const limited = await start({ quality: 1_500_000 });
    try {
      const heavy = films.find((f) => f.Media?.[0]?.bitrate > 1500);
      if (!heavy) throw new Error('no film over the limit on this server');
      const film = await limited.open({ key: heavy.ratingKey, source: serverId });
      expect(film?.url).toContain('/start.m3u8');
      const lines = async (url: string) => {
        const answer = await fetch(url, { headers: film!.headers });
        expect(answer.status).toBe(200);
        return (await answer.text()).split('\n').filter((l) => l && !l.startsWith('#')).map((l) => new URL(l, url).href);
      };
      const [list] = await lines(film!.url!);
      const [piece] = await lines(list);
      const answer = await fetch(piece, { headers: film!.headers });
      expect(answer.status).toBe(200);
      expect((await answer.arrayBuffer()).byteLength).toBeGreaterThan(1000);
      const tell = (type: any, position: number) => limited.playback({ type, key: heavy.ratingKey, source: serverId, position, duration: heavy.duration / 1000 });
      await tell('started', 0);
      await tell('stopped', 0);
      expect((await server('/transcode/sessions')).size ?? 0).toBe(0);
    } finally {
      await limited.stop();
    }
  }, LONG * 2);

  test('where a film was left is kept, and its end marks it watched', async () => {
    const film = films.at(-1)!;
    const key = film.ratingKey;
    const duration = film.duration / 1000;
    await unmark(key);
    try {
      await run.open({ key, source: serverId });
      const tell = (session: number, type: any, position: number) => run.playback({ type, key, source: serverId, session, position, duration });
      await tell(1, 'started', 0);
      await tell(1, 'progress', duration * 0.3);
      await tell(1, 'stopped', duration * 0.3);
      expect((await itemOf(key)).viewOffset / 1000).toBeCloseTo(duration * 0.3, 0);
      const again = await run.open({ key, source: serverId });
      expect((again as any).resume.position).toBeCloseTo(duration * 0.3, 0);
      await tell(2, 'started', duration * 0.3);
      await tell(2, 'progress', duration - 5);
      await tell(2, 'ended', duration);
      const now = await itemOf(key);
      expect([now.viewCount, now.viewOffset]).toEqual([1, undefined]);
    } finally {
      await unmark(key);
    }
  }, LONG);

  test('a film gone to near its end at once, and played out, is watched too', async () => {
    const film = films.at(-1)!;
    const duration = film.duration / 1000;
    await unmark(film.ratingKey);
    try {
      await run.open({ key: film.ratingKey, source: serverId });
      const tell = (type: any, position: number) => run.playback({ type, key: film.ratingKey, source: serverId, session: 3, position, duration });
      await tell('started', 0);
      await tell('ended', duration);
      expect((await itemOf(film.ratingKey)).viewCount).toBe(1);
    } finally {
      await unmark(film.ratingKey);
    }
  }, LONG);

  test('plex.tv gives a code to type', async () => {
    const fresh = await startPlugin({ fetch: (url, init) => fetch(url, init) });
    try {
      const page = await fresh.mount();
      await page.press('button', fresh.strings['signin.submit']);
      const code = await fresh.until(() => page.find('code'), { timeout: LONG });
      expect(code.props.value).toMatch(/^[A-Z0-9]{4}$/);
      await page.press('button', fresh.strings['link.cancel']);
    } finally {
      await fresh.stop();
    }
  }, LONG);
});
