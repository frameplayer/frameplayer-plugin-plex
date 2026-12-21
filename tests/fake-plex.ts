// A pretend Plex Media Server and a pretend plex.tv for the offline tests: one `fetch` for `startPlugin({ fetch })`
// over a small library kept in memory. The server's answers are shaped as a real one's are (looked at on 1.43.6);
// plex.tv's as its documentation has them. What a test wants to know or to change is on the object `fakePlex()`
// gives. Nothing here touches the network.

import { startPlugin } from '@frameplayer/plugin/test';
import { expect } from 'bun:test';

export const SERVER = 'http://192.168.1.20:32400';
/** The same server by the names plex.tv has for it. */
export const HOME = 'https://192-168-1-20.0123abc.plex.direct:32400';
export const AWAY = 'https://203-0-113-5.0123abc.plex.direct:32400';
export const RELAY = 'https://198-51-100-7.0123abc.plex.direct:8443';
export const SERVER_ID = 'machine-1';
export const SERVER_NAME = 'Attic';
export const CLIENT_ID = 'client-1';
export const CODE = 'K7QX';
export const PICTURES = 'transient-1';

export const ID = {
  movies: '1', shows: '2', music: '3',
  /** Two soundtracks (101, 102), subtitles inside (103) and beside it (104), chapters. */
  charade: '11',
  /** Two versions, 121 and 122. */
  general: '12',
  /** Under way: stopped at ten minutes. */
  friday: '13',
  /** Watched. */
  goldRush: '14',
  /** In two files. */
  napoleon: '15',
  show: '20', season1: '21', season2: '22', specials: '23',
  /** Watched, with an opening and credits. */
  s1e1: '31', s1e2: '32', s2e1: '33', special: '34',
  classics: '40', weekend: '50', keaton: 'keaton-key',
} as const;

const stream = (id: number, streamType: number, more: object) => ({ id, streamType, index: id % 10, ...more });
const video = (id: number, more: object = {}) => stream(id, 1, { codec: 'h264', displayTitle: '1080p (H.264)', ...more });
const media = (id: number, more: object = {}, streams: object[] = [], parts = 1) => ({
  id, bitrate: 8000, width: 1920, height: 1080, videoResolution: '1080', videoCodec: 'h264', container: 'mkv', ...more,
  Part: Array.from({ length: parts }, (_, i) => ({ id: id * 10 + i, key: `/library/parts/${id * 10 + i}/1/file.mkv`, container: 'mkv', Stream: [video(id * 10), stream(id * 10 + 1, 2, { codec: 'ac3', default: true, selected: true, displayTitle: 'English (AC3)' }), ...streams] })),
});
const keaton = { id: 7, tag: 'Buster Keaton', tagKey: ID.keaton, role: 'Johnnie Gray', thumb: 'https://metadata-static.plex.tv/keaton.jpg' };

function library(): Record<string, any> {
  const film = (ratingKey: string, title: string, year: number, addedAt: number, more: object = {}) => ({
    ratingKey, type: 'movie', title, titleSort: title.replace(/^The /, ''), year, addedAt, duration: 6_000_000, librarySectionID: 1,
    thumb: `/library/metadata/${ratingKey}/thumb/1`, art: `/library/metadata/${ratingKey}/art/1`, Media: [media(Number(ratingKey) * 10)], ...more,
  });
  const episode = (ratingKey: string, season: string, parentIndex: number, index: number, title: string, more: object = {}) => ({
    ratingKey, type: 'episode', title, index, parentIndex, parentRatingKey: season, grandparentRatingKey: ID.show, grandparentTitle: 'The Beverly Hillbillies', parentTitle: `Season ${parentIndex}`,
    duration: 1_500_000, addedAt: 50, thumb: `/library/metadata/${ratingKey}/thumb/1`, grandparentThumb: `/library/metadata/${ID.show}/thumb/1`, Media: [media(Number(ratingKey) * 10)], ...more,
  });
  const season = (ratingKey: string, index: number, title: string) => ({ ratingKey, type: 'season', index, title, parentRatingKey: ID.show, parentTitle: 'The Beverly Hillbillies', thumb: `/library/metadata/${ratingKey}/thumb/1` });
  const all = [
    film(ID.charade, 'Charade', 1963, 10, {
      summary: 'A widow is pursued by several men.', tagline: 'You can expect the unexpected', contentRating: 'NR', rating: 9.4, ratingImage: 'rottentomatoes://image.rating.ripe', audienceRating: 7.9,
      Genre: [{ id: 5, tag: 'Comedy' }], Director: [{ id: 8, tag: 'Stanley Donen', tagKey: 'donen-key' }], Role: [{ id: 9, tag: 'Audrey Hepburn', tagKey: 'hepburn-key', role: 'Regina Lampert' }],
      Guid: [{ id: 'imdb://tt0056923' }, { id: 'tmdb://4808' }], Chapter: [{ tag: 'Megève', startTimeOffset: 0 }, { tag: 'Paris', startTimeOffset: 300_000 }],
      Media: [{ ...media(111), Part: [{ id: 1110, key: '/library/parts/1110/1/charade.mkv', container: 'mkv', Stream: [
        video(100), stream(101, 2, { codec: 'ac3', languageCode: 'eng', default: true, selected: true, displayTitle: 'English (AC3)' }), stream(102, 2, { codec: 'aac', languageCode: 'fra', displayTitle: 'French (AAC)' }),
        stream(103, 3, { codec: 'srt', languageCode: 'eng', displayTitle: 'English (SRT)' }), { ...stream(104, 3, { codec: 'srt', languageCode: 'rus', displayTitle: 'Russian (SRT External)' }), index: undefined, key: '/library/streams/104' },
      ] }] }],
    }),
    film(ID.general, 'The General', 1926, 20, { Genre: [{ id: 5, tag: 'Comedy' }], Role: [keaton], Director: [keaton], Media: [media(121), media(122, { bitrate: 40000, videoResolution: '4k', width: 3840, height: 2160 })] }),
    film(ID.friday, 'His Girl Friday', 1940, 30, { viewOffset: 600_000, lastViewedAt: 1_700_000_000, duration: 5_520_000 }),
    film(ID.goldRush, 'The Gold Rush', 1925, 40, { viewCount: 1, lastViewedAt: 1_600_000_000 }),
    film(ID.napoleon, 'Napoleon', 1927, 5, { Media: [media(150, {}, [], 2)] }),
    { ratingKey: ID.show, type: 'show', title: 'The Beverly Hillbillies', titleSort: 'Beverly Hillbillies', year: 1962, addedAt: 50, librarySectionID: 2, thumb: `/library/metadata/${ID.show}/thumb/1`, art: `/library/metadata/${ID.show}/art/1`, Guid: [{ id: 'imdb://tt0055662' }, { id: 'tvdb://71471' }] },
    season(ID.specials, 0, 'Specials'), season(ID.season1, 1, 'Season 1'), season(ID.season2, 2, 'Season 2'),
    episode(ID.special, ID.specials, 0, 1, 'The Pilot'),
    episode(ID.s1e1, ID.season1, 1, 1, 'The Clampetts Strike Oil', { viewCount: 1, Marker: [{ type: 'intro', startTimeOffset: 10_000, endTimeOffset: 70_000 }, { type: 'credits', startTimeOffset: 1_440_000, endTimeOffset: 1_500_000 }] }),
    episode(ID.s1e2, ID.season1, 1, 2, 'Getting Settled'), episode(ID.s2e1, ID.season2, 2, 1, 'Jed Gets the Misery'),
    { ratingKey: ID.classics, type: 'collection', title: 'Silent Classics', childCount: 2, summary: 'Without a word.', thumb: `/library/collections/${ID.classics}/composite/1` },
    { ratingKey: ID.weekend, type: 'playlist', playlistType: 'video', title: 'Weekend', leafCount: 3, composite: `/playlists/${ID.weekend}/composite/1` },
  ];
  return Object.fromEntries(all.map((i) => [i.ratingKey, i]));
}

export interface Sent {
  n: number;
  /** `plex.tv`, or the address of the server it was sent to. */
  host: string;
  method: string;
  path: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  token: string;
  status: number;
  /** When it was answered, on the clock of `n`. */
  answered?: number;
}

export type Fake = ReturnType<typeof fakePlex>;

export function fakePlex() {
  const items = library();
  const requests: Sent[] = [];
  const failures: { how: number | 'network'; path?: RegExp }[] = [];
  const slows: { path: RegExp; ms: number }[] = [];
  let clock = 0;
  const state = {
    /** The viewer typed the code at plex.tv/link. */
    typed: false,
    accountToken: 'account-1',
    /** What the server takes, and what plex.tv has for it. */
    serverToken: 'server-1',
    offered: 'server-1',
    machineIdentifier: SERVER_ID as string,
    servers: true,
    /** A refusal of the server to play: its code and words. */
    refusal: null as null | { code: number; text: string },
    pictures: true,
    /** The server makes nothing of the reports, as of a film gone through too fast. */
    ignoring: false,
  };

  const children = (id: string) => Object.values(items).filter((i) => i.parentRatingKey === id);
  const leaves = (id: string) => Object.values(items).filter((i) => i.type === 'episode' && i.grandparentRatingKey === id).sort((a, b) => a.parentIndex - b.parentIndex || a.index - b.index);
  /** With the counts of what was seen, as the server gives them. */
  function told(item: any): any {
    if (item.type !== 'show' && item.type !== 'season') return structuredClone(item);
    const of = item.type === 'show' ? leaves(item.ratingKey) : children(item.ratingKey);
    return structuredClone({ ...item, leafCount: of.length, viewedLeafCount: of.filter((e) => e.viewCount).length });
  }
  const listed = (list: any[], query: Record<string, string> = {}) => {
    const [start, size] = [Number(query['X-Plex-Container-Start'] ?? 0), Number(query['X-Plex-Container-Size'] ?? 1000)];
    // A list has no tracks.
    const page = list.slice(start, start + size).map((i) => ({ ...told(i), Chapter: undefined, Marker: undefined, Media: i.Media?.map((m: any) => ({ ...m, Part: undefined })) }));
    return { size: page.length, totalSize: list.length, offset: start, Metadata: page };
  };

  function decision(q: Record<string, string>) {
    if (state.refusal) return { generalDecisionCode: state.refusal.code, generalDecisionText: state.refusal.text };
    const item = items[q.path.split('/').pop()!];
    const all = told(item).Media;
    const chosen = all[Number(q.mediaIndex)];
    const direct = q.directPlay === '1' && !(Number(q.videoBitrate) < chosen.bitrate);
    chosen.selected = true;
    chosen.id = String(chosen.id);
    chosen.Part[0].decision = direct ? 'directplay' : 'transcode';
    return { generalDecisionCode: direct ? 1000 : 1001, generalDecisionText: 'ok', Metadata: [{ ...item, Media: [chosen] }] };
  }

  function server(method: string, path: string, q: Record<string, string>): object | number {
    const [, a, b, c, d] = path.split('/');
    if (path === '/security/token') return state.pictures ? { token: PICTURES } : 400;
    if (path === '/library/sections/all') {
      return { Directory: [
        { key: ID.movies, type: 'movie', title: 'Films', composite: '/library/sections/1/composite/1' }, { key: ID.shows, type: 'show', title: 'Shows', composite: '/library/sections/2/composite/1' }, { key: ID.music, type: 'artist', title: 'Music' },
      ] };
    }
    if (path === '/hubs/continueWatching') {
      const next = leaves(ID.show).find((e) => e.parentIndex && !e.viewCount);
      const under = Object.values(items).filter((i) => i.viewOffset);
      return { Hub: [{ type: 'mixed', Metadata: listed([...under, ...(next && !under.includes(next) ? [next] : [])]).Metadata }] };
    }
    if (path === '/hubs/search') {
      const has = (text: string) => text.toLowerCase().includes(q.query.toLowerCase());
      const of = (type: string) => listed(Object.values(items).filter((i) => i.type === type && has(i.title))).Metadata;
      return { Hub: [...['movie', 'show', 'episode'].map((type) => ({ type, Metadata: of(type) })), ...['actor', 'director'].map((type) => ({ type, Directory: has(keaton.tag) ? [keaton] : [] }))] };
    }
    if (a === 'library' && b === 'sections') {
      const type = c === ID.shows ? 'show' : 'movie';
      if (d === 'genre') return { Directory: type === 'movie' ? [{ key: '5', title: 'Comedy' }] : [] };
      if (d === 'collections') return listed(type === 'movie' ? [items[ID.classics]] : [], q);
      let list = Object.values(items).filter((i) => i.type === type);
      if (q.genre) list = list.filter((i) => i.Genre?.some((g: any) => String(g.id) === q.genre));
      if (q.unwatched) list = list.filter((i) => !i.viewCount);
      const [field, down] = (q.sort ?? 'titleSort').split(',')[0].split(':');
      const by = (i: any) => i[field.replace('episode.', '')] ?? 0;
      list.sort((x, y) => (by(x) < by(y) ? -1 : 1) * (down === 'desc' ? -1 : 1));
      return listed(list, q);
    }
    if (a === 'library' && b === 'collections') return listed([items[ID.general], items[ID.goldRush]], q);
    if (a === 'library' && b === 'people') return listed([items[ID.general]]);
    if (a === 'library' && b === 'parts' && method === 'PUT') {
      for (const s of Object.values(items).flatMap((i) => i.Media ?? []).flatMap((m: any) => m.Part).find((p: any) => String(p.id) === c)?.Stream ?? []) {
        if (s.streamType === 2 && q.audioStreamID) s.selected = String(s.id) === q.audioStreamID;
        if (s.streamType === 3 && q.subtitleStreamID) s.selected = String(s.id) === q.subtitleStreamID;
      }
      return {};
    }
    if (path === '/playlists') return listed([items[ID.weekend]], q);
    if (a === 'playlists') return listed([items[ID.charade], items[ID.s1e2], items[ID.charade]], q);
    if (a === 'library' && b === 'metadata') {
      const item = items[c];
      if (!item) return 404;
      if (d === 'children') return listed(item.type === 'show' ? children(c).sort((x, y) => x.index - y.index) : children(c), q);
      if (d === 'allLeaves') return listed(leaves(c), q);
      if (d === 'similar') return listed(c === ID.charade ? [items[ID.friday]] : []);
      const next = item.type === 'show' && leaves(c).find((e) => e.parentIndex && !e.viewCount);
      return { size: 1, Metadata: [{ ...told(item), ...(next && { OnDeck: { Metadata: told(next) } }) }] };
    }
    if (path === '/:/scrobble' || path === '/:/unscrobble') {
      const item = items[q.key];
      for (const one of item.type === 'show' ? leaves(q.key) : item.type === 'season' ? children(q.key) : [item]) {
        one.viewCount = path === '/:/scrobble' ? 1 : undefined;
        delete one.viewOffset;
      }
      return {};
    }
    if (path === '/:/timeline') {
      const item = items[q.ratingKey];
      const at = Number(q.time);
      if (state.ignoring) return { playbackState: 'ignore', viewCount: item.viewCount ?? 0 };
      if (at > item.duration * 0.9) {
        item.viewCount = 1;
        delete item.viewOffset;
      } else if (at > 0) item.viewOffset = at;
      return { playbackState: item.viewCount ? 'complete' : 'progress', viewCount: item.viewCount ?? 0 };
    }
    if (path === '/video/:/transcode/universal/decision') return decision(q);
    return 404;
  }

  function plexTv(method: string, path: string, token: string): object | number {
    if (method === 'POST' && path === '/api/v2/pins') return { id: 77, code: CODE, expiresIn: 900, authToken: null };
    if (path === '/api/v2/pins/77') return { id: 77, code: CODE, authToken: state.typed ? state.accountToken : null };
    if (token !== state.accountToken) return 401;
    if (path === '/api/v2/user') return { title: 'Ann', username: 'ann' };
    if (path === '/api/v2/users/signout') return {};
    if (path === '/api/v2/resources') {
      const connection = (uri: string, address: string, port: number, more: object) => ({ uri, address, port, protocol: 'https', local: false, relay: false, ...more });
      return [
        ...(state.servers ? [{
          name: SERVER_NAME, clientIdentifier: SERVER_ID, provides: 'server', owned: true, accessToken: state.offered,
          connections: [connection(RELAY, '198.51.100.7', 8443, { relay: true }), connection(AWAY, '203.0.113.5', 32400, {}), connection(HOME, '192.168.1.20', 32400, { local: true })],
        }] : []),
        { name: 'Phone', clientIdentifier: 'phone', provides: 'client,player' },
      ];
    }
    return 404;
  }

  async function fetch(url: string, init: RequestInit = {}): Promise<Response> {
    const at = new URL(url);
    const headers = Object.fromEntries(new Headers(init.headers).entries());
    const sent: Sent = {
      n: ++clock, host: at.host === 'plex.tv' ? 'plex.tv' : at.origin, method: init.method ?? 'GET', path: at.pathname, query: Object.fromEntries(at.searchParams), headers, token: headers['x-plex-token'] ?? '', status: 0,
    };
    requests.push(sent);
    const slow = slows.find((s) => s.path.test(sent.path));
    if (slow) await Bun.sleep(slow.ms);
    const failed = failures.find((f) => !f.path || f.path.test(sent.path));
    if (failed?.how === 'network') throw new TypeError('no route to the server');
    let body: object | number;
    if (failed) body = failed.how as number;
    else if (sent.host === 'plex.tv') body = plexTv(sent.method, sent.path, sent.token);
    else if (sent.path === '/identity') body = { MediaContainer: { machineIdentifier: state.machineIdentifier, version: '1.43.6.11212-abcdef' } };
    else if (sent.token !== state.serverToken) body = 401;
    else {
      const answer = server(sent.method, sent.path, sent.query);
      body = typeof answer === 'number' ? answer : { MediaContainer: answer };
    }
    sent.status = typeof body === 'number' ? body : 200;
    sent.answered = ++clock;
    return typeof body === 'number' ? new Response('', { status: body }) : Response.json(body);
  }

  return {
    fetch, requests, state, items,
    /** The requests of a method to a path, in order. */
    sent: (method: string, path: string | RegExp) => requests.filter((r) => r.method === method && (typeof path === 'string' ? r.path === path : path.test(r.path))),
    fail: (how: number | 'network', path?: RegExp) => void failures.unshift({ how, path }),
    mend: () => void (failures.length = 0),
    slow: (path: RegExp, ms: number) => void slows.push({ path, ms }),
    /** What a signed-in viewer has kept. */
    signedIn: (more: Record<string, unknown> = {}) => ({
      storage: { account: { userName: 'Ann', server: { address: SERVER, serverId: SERVER_ID, serverName: SERVER_NAME, version: '1.43.6.11212-abcdef', local: true } }, clientId: CLIENT_ID, ...more },
      secrets: { account: 'account-1', token: 'server-1' },
      origins: [SERVER],
    }),
    /** An account without a server chosen. */
    linked: (more: Record<string, unknown> = {}) => ({ storage: { account: { userName: 'Ann' }, clientId: CLIENT_ID, ...more }, secrets: { account: 'account-1' } }),
  };
}

// ---- For the tests ----

export type Run = Awaited<ReturnType<typeof startPlugin>>;
export type Surface = Awaited<ReturnType<Run['mount']>>;
export type Node = ReturnType<Surface['find']>;
export type Options = NonNullable<Parameters<typeof startPlugin>[0]>;

/** A test's body with a started plugin: none of its errors at the end, and it is stopped whatever happened. */
export async function watch(options: Options, body: (run: Run) => Promise<void>): Promise<void> {
  const run = await startPlugin(options);
  try {
    await body(run);
    expect(run.errors).toEqual([]);
  } finally {
    await run.stop();
  }
}

/** A signed-in viewer; `prefs` is what the plugin kept of their choices. */
export const viewer = (fake: Fake, prefs?: Record<string, unknown>): Options => ({ fetch: fake.fetch, ...fake.signedIn(prefs ? { prefs } : {}) });
export const cardsIn = (node: Node) => node.kids.filter((k) => k.tag === 'fp-card');
export const titles = (node: Node) => cardsIn(node).map((c) => c.props.title);
