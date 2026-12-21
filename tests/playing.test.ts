// The film the player is handed, and what the server is told while it plays, against `fake-plex.ts`.

import { describe, expect, test } from 'bun:test';
import { fakePlex, ID, SERVER, SERVER_ID, viewer, watch, type Fake, type Run } from './fake-plex';

type Event = Parameters<Run['playback']>[0];
const reports = (fake: Fake) => fake.sent('POST', '/:/timeline');
const said = (fake: Fake) => reports(fake).map((r) => [r.query.state, Number(r.query.time)]);
const decisions = (fake: Fake) => fake.sent('GET', '/video/:/transcode/universal/decision');

async function opened(run: Run, key: string = ID.charade) {
  const film = await run.open({ key, source: SERVER_ID });
  expect(film?.key).toBe(key);
  return (type: Event['type'], more: Partial<Event> = {}) => run.playback({ type, key, source: SERVER_ID, ...more });
}

describe('the film', () => {
  test('is the file itself, with its tracks, chapters and numbers in the catalogs; the token is in a header', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      const film = await run.open({ key: ID.charade, source: SERVER_ID });
      expect(film).toMatchObject({
        key: ID.charade, source: SERVER_ID, title: 'Charade (1963)', url: `${SERVER}/library/parts/1110/1/charade.mkv`,
        chapters: [{ start: 0, title: 'Megève' }, { start: 300, title: 'Paris' }], ids: { imdb: 'tt0056923' },
        subtitles: [{ url: `${SERVER}/library/streams/104?encoding=utf-8`, lang: 'rus' }],
      });
      expect(film!.headers!['X-Plex-Token']).toBe('server-1');
      expect(JSON.stringify({ ...film, headers: null })).not.toContain('server-1');
      // The server was asked whether it may be played at all.
      expect(decisions(fake).length).toBe(1);
      expect(decisions(fake)[0].query).toMatchObject({ directPlay: '1', location: 'lan', path: `/library/metadata/${ID.charade}` });
    });
  });

  test('an episode has its opening, its credits, its show in order and the show\'s numbers', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      const film = await run.open({ key: ID.s1e1, source: SERVER_ID });
      expect(film).toMatchObject({ group: ID.season1, skip: { intro: { start: 10, end: 70 }, credits: { start: 1440, end: 1500 } } });
      expect(film!.episodes!.map((e) => e.key)).toEqual([ID.s1e1, ID.s1e2, ID.s2e1]);
      expect(JSON.stringify(film!.ids)).toContain('tt0055662');
    });
  });

  test('over the limit it is a stream the server makes, with its soundtracks to choose from', async () => {
    const fake = fakePlex();
    await watch(viewer(fake, { quality: 3_000_000 }), async (run) => {
      const film = await run.open({ key: ID.charade, source: SERVER_ID });
      const at = new URL(film!.url);
      expect(at.pathname).toBe('/video/:/transcode/universal/start.m3u8');
      expect(at.searchParams.get('videoBitrate')).toBe('3000');
      expect(at.searchParams.has('X-Plex-Token')).toBe(false);
      expect(film!.headers!['X-Plex-Session-Identifier']).toBe(at.searchParams.get('transcodeSessionId')!);
      expect(film!.variants!.map((v) => v.id)).toEqual(['111|a101', '111|a102']);
      const french = await run.open({ key: ID.charade, source: SERVER_ID, variant: '111|a102' });
      expect(french!.variant).toBe('111|a102');
      expect(fake.sent('PUT', '/library/parts/1110')[0].query).toEqual({ audioStreamID: '102' });
    });
  });

  test('subtitles inside a converted film are drawn into its picture', async () => {
    const fake = fakePlex();
    for (const s of fake.items[ID.charade].Media[0].Part[0].Stream) if (s.id === 103) s.selected = true;
    await watch(viewer(fake, { quality: 3_000_000 }), async (run) => {
      const film = await run.open({ key: ID.charade, source: SERVER_ID });
      expect(new URL(film!.url).searchParams.get('subtitles')).toBe('burn');
      expect(film!.subtitle).toBe(false);
    });
  });

  test('a film in two files is joined by the server', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      const film = await run.open({ key: ID.napoleon, source: SERVER_ID });
      expect(new URL(film!.url).searchParams.get('partIndex')).toBe('-1');
      // Its ends are not read from the first file alone.
      expect(await run.open({ key: ID.napoleon, source: SERVER_ID, prepare: true })).toBeUndefined();
    });
  });

  test('what the server refuses to play is not played, and its words are shown', async () => {
    const fake = fakePlex();
    fake.state.refusal = { code: 2006, text: 'Remote playback needs a Plex Pass.' };
    await watch(viewer(fake), async (run) => {
      const page = await run.mount();
      await page.fire(await run.until(() => page.find('card', 'His Girl Friday')), 'play');
      await run.until(() => run.toasts.length);
      expect(run.toasts[0]).toContain('Remote playback needs a Plex Pass.');
      expect(run.opened).toEqual([]);
      expect(await run.open({ key: ID.friday, source: SERVER_ID })).toMatchObject({ refused: 'unavailable' });
    });
  });

  test('one of another server, or gone from this one, is refused with the reason', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      expect(await run.open({ key: ID.charade, source: 'machine-2' })).toMatchObject({ refused: 'unavailable' });
      expect(await run.open({ key: '999', source: SERVER_ID })).toMatchObject({ refused: 'unavailable' });
      fake.fail('network');
      expect(await run.open({ key: ID.charade, source: SERVER_ID })).toMatchObject({ refused: 'network' });
    });
  });
});

describe('in a room', () => {
  test('a film may be opened by the others: its key and its server are the same for all of them, and are no address', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      const film = await run.open({ key: ID.charade, source: SERVER_ID, room: true });
      expect(film).toMatchObject({ key: ID.charade, source: SERVER_ID, shareable: true });
      // Another server: theirs is not asked for a title that only has the same number.
      const asked = fake.requests.length;
      expect(await run.open({ key: ID.charade, source: 'machine-2', room: true })).toMatchObject({ refused: 'unavailable' });
      expect(fake.requests.length).toBe(asked);
    });
  });

  test('a key that is no number of a title is not put into a request', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      for (const key of ['../../:/scrobble?key=11', '11/children', '11?x=1', '']) {
        expect(await run.open({ key, source: SERVER_ID, room: true })).toMatchObject({ refused: 'unavailable' });
      }
      expect(fake.requests).toEqual([]);
    });
  });
});

describe('the reports', () => {
  test('say where the film is, under one session', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      const tell = await opened(run);
      await tell('started');
      await tell('progress', { position: 12.5 });
      await tell('paused', { position: 61, paused: true });
      await tell('resumed', { position: 61 });
      await tell('stopped', { position: 1050, duration: 6000 });
      await run.until(() => reports(fake).length === 5);
      expect(said(fake)).toEqual([['playing', 0], ['playing', 12_500], ['paused', 61_000], ['playing', 61_000], ['stopped', 1_050_000]]);
      expect(new Set(reports(fake).map((r) => r.headers['x-plex-session-identifier'])).size).toBe(1);
      expect(fake.items[ID.charade].viewOffset).toBe(1_050_000);
    });
  });

  test('a film played to its end is stopped once, and watched', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      const tell = await opened(run);
      await tell('started');
      await tell('ended', { position: 5999 });
      await tell('stopped', { position: 5999 });
      await run.settle();
      expect(said(fake).map(([state]) => state)).toEqual(['playing', 'stopped']);
      expect(fake.items[ID.charade].viewCount).toBe(1);
      // The server counted it: it is not counted twice.
      expect(fake.sent('PUT', '/:/scrobble')).toEqual([]);
    });
  });

  test('a film whose end the server made nothing of is marked watched; one only closed is not', async () => {
    const fake = fakePlex();
    fake.state.ignoring = true;
    await watch(viewer(fake), async (run) => {
      const tell = await opened(run);
      await tell('started');
      await tell('stopped', { position: 5999 });
      expect(fake.sent('PUT', '/:/scrobble')).toEqual([]);
      const again = await opened(run);
      await again('started', { session: 2 });
      await again('ended', { session: 2, position: 5999 });
      expect(fake.sent('PUT', '/:/scrobble').map((r) => r.query.key)).toEqual([ID.charade]);
    });
  });

  test('a film closed before it began leaves the place the viewer was at', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      const tell = await opened(run, ID.friday);
      await tell('stopped', { position: 0 });
      expect(reports(fake)).toEqual([]);
      expect(fake.items[ID.friday].viewOffset).toBe(600_000);
    });
  });

  test('go to a slow server in the order things happened, each after the one before was answered', async () => {
    const fake = fakePlex();
    fake.slow(/timeline/, 40);
    await watch(viewer(fake), async (run) => {
      const tell = await opened(run);
      await tell('started');
      await tell('progress', { position: 5 });
      await tell('paused', { position: 6, paused: true });
      await tell('stopped', { position: 6 });
      const all = reports(fake);
      expect(all.map((r) => r.query.state)).toEqual(['playing', 'paused', 'stopped']);
      expect(all[1].n).toBeGreaterThan(all[0].answered!);
      expect(all[2].n).toBeGreaterThan(all[1].answered!);
    });
  });

  test('a track picked in the player is kept on the server, and no subtitles as 0', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      const tell = await opened(run);
      await tell('started');
      await tell('track', { position: 30, track: { kind: 'audio', place: 2 } });
      await tell('track', { position: 31, track: { kind: 'subtitle', place: 2, external: true } });
      await tell('track', { position: 32, track: { kind: 'subtitle', place: null } });
      await tell('track', { position: 33, track: { kind: 'audio', place: 9 } });
      await run.settle();
      expect(fake.sent('PUT', '/library/parts/1110').map((r) => r.query)).toEqual([{ audioStreamID: '102' }, { subtitleStreamID: '104' }, { subtitleStreamID: '0' }]);
    });
  });

  test('a film of another server reports nothing', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      await opened(run);
      await run.playback({ type: 'started', key: ID.charade, source: 'machine-2', position: 5 });
      await run.settle();
      expect(reports(fake)).toEqual([]);
    });
  });
});

test('a file that did not play is put in again as a converted stream, once', async () => {
  const fake = fakePlex();
  await watch(viewer(fake), async (run) => {
    const tell = await opened(run);
    await tell('failed');
    await run.until(() => run.replaced.length === 1);
    expect(new URL(run.replaced[0].film.url).pathname).toBe('/video/:/transcode/universal/start.m3u8');
    expect(decisions(fake).map((r) => r.query.directPlay)).toEqual(['1', '0']);
    await run.playback({ type: 'failed', key: ID.charade, source: SERVER_ID, session: 2 });
    await run.settle();
    expect(run.replaced.length).toBe(1);
  });
});

test('after a film is closed the home page shows how far it was watched', async () => {
  const fake = fakePlex();
  await watch(viewer(fake), async (run) => {
    const page = await run.mount();
    const under = () => page.find('shelf', run.strings['home.continue']);
    await run.until(under);
    const tell = await opened(run);
    await tell('started');
    await tell('stopped', { position: 1500 });
    const card = await run.until(() => under().kids.find((k) => k.props.id === ID.charade));
    expect(card.props.progress).toBe(0.25);
    expect(page.query('spinner')).toBeNull();
  });
});
