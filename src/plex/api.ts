// The Plex Media Server, as the plugin talks to it: one function per thing asked. What the server answers is in its
// documentation, https://developer.plex.tv/pms/; where a real server (1.43) differs, it is said here.
//
// Every request goes through the player's `fetch`, to the one address the viewer allowed. The viewer's token is in
// the `X-Plex-Token` header and nowhere else: never in an address, which is what ends up in logs. The player sends no
// header with a picture, so a picture's address carries a transient token, which the server makes for that, and
// forgets within two days (`pictureToken`).

import manifest from '../../plugin.json';
import { query, type QueryValue } from '../lib/util';
import type { Container, Directory, Media, Part } from './types';

export const CLIENT = 'Frame Player';
/** The plugin's version, as the server's list of devices shows it. */
export const VERSION: string = manifest.version;
const LIBRARY = 'com.plexapp.plugins.library';

/** Where the server is and who asks. */
export interface Place {
  /** The address, with its path when the server is under one, no slash at the end. */
  address: string;
  clientId: string;
  /** In the viewer's own network: what the server allows a stream to weigh depends on it. */
  local?: boolean;
}

export class Unauthorized extends Error {
  constructor() {
    super('unauthorized');
    this.name = 'Unauthorized';
  }
}

export class ServerError extends Error {
  status: number;
  constructor(status: number) {
    super(`the server answered ${status}`);
    this.name = 'ServerError';
    this.status = status;
  }
}

/** The server was not reached at all: off, or starting again. */
export class Unreachable extends Error {
  constructor(why: unknown) {
    super(String((why as Error)?.message ?? why));
    this.name = 'Unreachable';
  }
}

/** The headers that say who is asking; with a token once there is one. */
export function who(clientId: string, token?: string | null): Record<string, string> {
  return {
    Accept: 'application/json',
    'X-Plex-Client-Identifier': clientId,
    'X-Plex-Product': CLIENT,
    'X-Plex-Version': VERSION,
    'X-Plex-Platform': CLIENT,
    'X-Plex-Device': CLIENT,
    'X-Plex-Device-Name': CLIENT,
    ...(token && { 'X-Plex-Token': token }),
  };
}

/** What a card does not need of an item, asked to be left out: the lists are several times shorter without it. */
const NOT_ON_CARDS = 'Image,UltraBlurColors,Role,Genre,Director,Writer,Producer,Country,Collection';

/** What a library is sorted by, in the server's names. */
export type SortBy = 'titleSort' | 'addedAt' | 'originallyAvailableAt' | 'audienceRating' | 'lastViewedAt' | 'random';

/** One page of a library, as the viewer asked to see it. */
export interface Listing {
  sectionId: string;
  /** `movie` or `show`. */
  type: string;
  start?: number;
  limit?: number;
  sortBy?: SortBy;
  descending?: boolean;
  unwatched?: boolean;
  /** A genre by its number in the library. */
  genre?: string;
}

/** How a film is asked for: the same for the decision and for the stream made after it. */
export interface Playing {
  /** The version's place among the item's, from 0. */
  mediaIndex: number;
  /** The film is in several files: the server joins them, which only a stream of its making can do. */
  joined: boolean;
  /** This playing's own name, for the decision, the stream and the reports alike. */
  session: string;
  /** What the player decodes (`clientProfile`). */
  profile: string;
  /** The most a stream may weigh, in kilobits a second; none for the file as it is. */
  kbps?: number;
  /** Not the file as it is. */
  convert?: boolean;
  /** Draw the chosen subtitles into the picture: ones inside a film that is converted reach the player no other way. */
  burn?: boolean;
}

export type Api = ReturnType<typeof connect>;

/** A connection to one server as one viewer; `token` null before it is known, `pictures` the transient token. */
export function connect(place: Place, token: string | null, pictures = '') {
  async function call(method: string, path: string, params?: Record<string, QueryValue>, headers?: Record<string, string>): Promise<Container> {
    const answer = await fetch(place.address + path + query(params ?? {}), { method, headers: { ...who(place.clientId, token), ...headers } }).catch((e) => {
      throw new Unreachable(e);
    });
    // Every answer is read whole: one left unread counts against the plugin's memory.
    const text = await answer.text();
    if (answer.status === 401) throw new Unauthorized();
    if (!answer.ok) throw new ServerError(answer.status);
    try {
      return (JSON.parse(text) as { MediaContainer?: Container })?.MediaContainer ?? {};
    } catch {
      return {};
    }
  }
  const get = (path: string, params?: Record<string, QueryValue>) => call('GET', path, params);
  const card = { excludeElements: NOT_ON_CARDS };
  const page = (start: number, limit: number) => ({ 'X-Plex-Container-Start': start, 'X-Plex-Container-Size': limit });

  const playing = (id: string, how: Playing): Record<string, QueryValue> => ({
    path: `/library/metadata/${id}`,
    mediaIndex: how.mediaIndex,
    partIndex: how.joined ? -1 : 0,
    protocol: 'hls',
    // `hasMDE` is left out: with it the server gives the file whatever the limit is.
    directPlay: !how.convert && !how.joined ? 1 : 0,
    // Under a limit too: a picture that fits it is sent as it is.
    directStream: 1,
    directStreamAudio: 1,
    videoBitrate: how.kbps,
    subtitles: how.burn ? 'burn' : 'none',
    location: place.local ? 'lan' : 'wan',
    transcodeSessionId: how.session,
    'X-Plex-Session-Identifier': how.session,
    'X-Plex-Client-Identifier': place.clientId,
    'X-Plex-Product': CLIENT,
    'X-Plex-Platform': CLIENT,
    'X-Plex-Client-Profile-Name': 'Generic',
    'X-Plex-Client-Profile-Extra': how.profile,
  });

  /** A picture, made as large as it is drawn. One of a person is kept by Plex, and the server fetches it for us: no other server is asked. */
  const image = (path: string | undefined, width: number, height: number): string | undefined =>
    path ? `${place.address}/photo/:/transcode${query({ url: path, width, height, minSize: 1, upscale: 0, 'X-Plex-Token': pictures })}` : undefined;

  return {
    place,

    // ---- Who ----

    /** Who the server is; answered to anybody. */
    identity: () => get('/identity'),
    /** The transient token of the pictures. */
    async pictureToken(): Promise<string> {
      return String(((await call('POST', '/security/token', { type: 'delegation', scope: 'all' })) as { token?: string }).token ?? '');
    },

    // ---- Lists ----

    libraries: () => get('/library/sections/all'),
    /** What is under way and what is next, in one list, as Plex has them. */
    continueWatching: (count = 20) => get('/hubs/continueWatching', { count, ...card }),
    items({ sectionId, type, start = 0, limit = 60, sortBy = 'titleSort', descending = false, unwatched, genre }: Listing) {
      const show = type === 'show';
      // The newest of a library: a show by its newest episode, a film by the day it was added.
      const by = show && sortBy === 'addedAt' ? 'episode.addedAt' : sortBy;
      // The name only breaks ties, so it runs forward whichever way the rest does.
      const sort = by === 'random' ? 'random' : `${by}${descending ? ':desc' : ''}${by === 'titleSort' ? '' : ',titleSort'}`;
      return get(`/library/sections/${sectionId}/all`, {
        type: show ? 2 : 1, sort, genre, ...(unwatched && { [show ? 'show.unwatchedLeaves' : 'unwatched']: 1 }), ...page(start, limit), ...card,
      });
    },
    genres: (sectionId: string, type: string) => get(`/library/sections/${sectionId}/genre`, { type: type === 'show' ? 2 : 1 }),
    collections: (sectionId: string) => get(`/library/sections/${sectionId}/collections`, { ...page(0, 500), ...card }),
    collectionItems: (id: string) => get(`/library/collections/${id}/items`, { ...page(0, 500), ...card }),
    playlists: () => get('/playlists', { playlistType: 'video', type: 15, ...page(0, 200) }),
    playlistItems: (id: string) => get(`/playlists/${id}/items`, { ...page(0, 500), ...card }),
    search: (words: string, limit = 30) => get('/hubs/search', { query: words, limit, ...card }),
    similar: (id: string, count = 12) => get(`/library/metadata/${id}/similar`, { count, ...card }),
    /** What of the libraries a person is in. */
    personItems: (id: string) => get(`/library/people/${id}/media`, card),

    // ---- One title ----

    item: (id: string) => get(`/library/metadata/${id}`, { includeGuids: 1, includeMarkers: 1, includeChapters: 1, includeOnDeck: 1 }),
    /** A show's seasons, a season's episodes. */
    children: (id: string) => get(`/library/metadata/${id}/children`, card),
    /** Every episode of a show, in its order. */
    allEpisodes: (id: string) => get(`/library/metadata/${id}/allLeaves`, { excludeElements: `${NOT_ON_CARDS},Media` }),

    // ---- The viewer's marks ----

    setWatched: (id: string, watched: boolean) => call('PUT', watched ? '/:/scrobble' : '/:/unscrobble', { identifier: LIBRARY, key: id }),
    /** Which tracks the server plays for this viewer, by their streams' numbers; subtitle 0 is none. Kept on the server, as Plex's own apps keep it. */
    selectStreams: (partId: number | string, streams: { audio?: string; subtitle?: string }) =>
      call('PUT', `/library/parts/${partId}`, { audioStreamID: streams.audio, subtitleStreamID: streams.subtitle }),

    // ---- Playing ----

    /** What the server would send of this item to a player that decodes the profile. Whether it may at all is the server's to say. */
    decision: (id: string, how: Playing) => get('/video/:/transcode/universal/decision', playing(id, how)),
    /** Where a film is: every few seconds while it plays, and at once when it is paused or left. Times in milliseconds. */
    timeline: (session: string, at: { id: string; state: 'playing' | 'paused' | 'stopped'; time: number; duration?: number }) =>
      call(
        'POST',
        '/:/timeline',
        { ratingKey: at.id, key: `/library/metadata/${at.id}`, state: at.state, time: at.time, duration: at.duration },
        { 'X-Plex-Session-Identifier': session },
      ),

    // ---- Addresses the player loads by itself ----

    image,
    /**
     * A library's picture: a few of its posters, which the server puts together itself. The documentation has its
     * address in the list of libraries (`composite`); a real server (1.43.6) leaves it out there and answers it all
     * the same. The number at its end may be any: this one moves with what the library holds, so that a picture kept
     * by the player is not an old one.
     */
    libraryImage: (library: Directory, width: number, height: number): string | undefined =>
      image(library.composite ?? `/library/sections/${library.key}/composite/${library.contentChangedAt ?? library.updatedAt ?? 0}${query({ width, height })}`, width, height),
    /** The file itself, as it is on the server. */
    fileUrl: (part: Part): string => place.address + part.key,
    /** A stream the server makes for this player. */
    streamUrl: (id: string, how: Playing): string => `${place.address}/video/:/transcode/universal/start.m3u8${query(playing(id, how))}`,
    /** A subtitle file beside the film, in UTF-8. */
    subtitleUrl: (key: string): string => `${place.address}${key}${query({ encoding: 'utf-8' })}`,
    /** What goes with the film's own requests. */
    streamHeaders(session: string): Record<string, string> {
      const { Accept: _, ...headers } = who(place.clientId, token);
      return { ...headers, 'X-Plex-Session-Identifier': session };
    },
  };
}

/** The version a decision is about. */
export const decided = (container: Container | null): Media | undefined => {
  const media = container?.Metadata?.[0]?.Media;
  return media?.find((m) => m.selected) ?? media?.[0];
};
