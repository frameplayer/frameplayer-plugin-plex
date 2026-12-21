// Playing: the film the player is handed for an item, the film it asks for again from its history and its queue,
// and what the server is told while one plays.

import { log, player, t, toast, type Capabilities, type Film, type FilmIds, type PlaybackEvent, type Refusal } from '@frameplayer/plugin';
import { decided, ServerError, Unauthorized, type Api, type Playing as How } from '../plex/api';
import { clientProfile } from '../plex/profile';
import type { Item } from '../plex/types';
import { filmOf, mediaOf, parseVariant, tracksOf, type Choice, type Made } from '../lib/film';
import { idsOf } from '../lib/ids';
import { newId, toMs } from '../lib/util';
import { itemOf, without } from './library';
import { prefs } from './prefs.svelte';
import { plex } from './session.svelte';

export type { Choice } from '../lib/film';

/** The server has nothing of it for this player, or will not send it: `why` in the server's words, when it said. */
class NoStream extends Error {
  why: string;
  constructor(why = '') {
    super(`no stream: ${why}`);
    this.why = why;
  }
}

/** A film that plays, or is about to: what was made for it and what the viewer chose. */
interface Playing {
  made: Made;
  choice: Choice;
  /** It failed once and was put in again: a second failure is the viewer's to see. */
  retried?: boolean;
  /** Something of it was seen: until then a stop says nothing of where the viewer is. */
  began?: boolean;
  /** It played to its end, and the server was told: the `stopped` that follows has nothing to add. */
  ended?: boolean;
}

/** Films handed to the player, by key, until it says which opening they are; then by its number. */
const pending = new Map<string, Playing>();
const playing = new Map<number, Playing>();
/** The highest opening known: a later one has a higher number, so an event of a lower one is not of a film just handed over. */
let newest = 0;
/** Reports go one after another: a pause must not overtake the start it follows. */
let reports: Promise<unknown> = Promise.resolve();
/** How many reports wait their turn. */
let queued = 0;
/** How long one report may take: a server that hangs must not hold the next ones, nor the player's own call. */
const REPORT_MS = 8000;
/** How long the player is made to wait for the last word about a film. */
const LAST_MS = 10_000;

/** What the player decodes, asked of it once. A player that cannot say gives none, and the profile then names what it plays. */
let decoders: Partial<Capabilities> | null = null;
async function capabilities(): Promise<Partial<Capabilities>> {
  if (!decoders) {
    try {
      decoders = await player.capabilities();
    } catch (e) {
      log.warn('capabilities:', String((e as Error)?.message ?? e));
      decoders = {};
    }
  }
  return decoders;
}

/** An episode's show in its order, for the player's queue: without the specials, unless it is one. */
async function showOf(api: Api, item: Item): Promise<Item[] | undefined> {
  if (item.type !== 'episode' || !item.grandparentRatingKey) return undefined;
  const all = (await api.allEpisodes(item.grandparentRatingKey).catch(without))?.Metadata;
  return all?.filter((e) => e.parentIndex !== 0 || item.parentIndex === 0);
}

/** Which title it is in the public catalogs. An episode's own numbers are no use there: its show's are. */
async function catalogued(api: Api, item: Item): Promise<FilmIds | undefined> {
  if (item.type !== 'episode') return idsOf(item);
  return item.grandparentRatingKey ? idsOf(item, await itemOf(api, item.grandparentRatingKey).catch(without) ?? undefined) : undefined;
}

interface Asked {
  /** Nothing will play: the player reads the film's ends, so the file itself is given. */
  prepare?: boolean;
  /** The file as it is did not play: ask the server to convert it. */
  convert?: boolean;
  /** The queue stays as it is: no need to ask for the show. */
  alone?: boolean;
}

/** From here on a decision is a refusal: the server cannot make a stream, or the account may not have one. */
const REFUSED = 2000;

/** Asks the server for the item and how it would send it, and makes the film. */
function build(id: string, choice: Choice, asked: Asked = {}): Promise<Made> {
  return plex.ask(async (api) => {
    const [item, decodes] = await Promise.all([itemOf(api, id), capabilities()]);
    const { media, index } = mediaOf(item, choice.mediaId);
    const part = media?.Part?.[0];
    if (!media || !part) throw new NoStream();
    const how: How = {
      mediaIndex: index,
      joined: (media.Part?.length ?? 0) > 1,
      session: newId(),
      profile: clientProfile(decodes),
      ...(prefs.quality && { kbps: Math.round(prefs.quality / 1000) }),
      convert: asked.convert,
    };
    // The server reads which tracks to send from what it keeps for the viewer: a choice is kept there first.
    if (!asked.prepare && (choice.audio !== undefined || choice.subtitle !== undefined)) {
      await api.selectStreams(part.id, { audio: choice.audio, subtitle: choice.subtitle === 'off' ? '0' : choice.subtitle });
    }
    const decide = async () => {
      const decision = await api.decision(id, how);
      if ((decision.generalDecisionCode ?? 0) >= REFUSED) throw new NoStream(decision.generalDecisionText);
      return decision;
    };
    const [first, episodes, ids] = await Promise.all([
      asked.prepare ? null : decide(),
      asked.alone ? undefined : showOf(api, item),
      asked.prepare ? undefined : catalogued(api, item),
    ]);
    let decision = first;
    // A converted stream carries none of the film's own subtitles: the ones chosen are drawn into its picture.
    if (decision && decided(decision)?.Part?.[0]?.decision !== 'directplay' && choice.subtitle !== 'off') {
      const tracks = tracksOf(media);
      const wanted = choice.subtitle ?? tracks.subtitles.find((s) => s.selected)?.id;
      if (wanted !== undefined && tracks.inside.some((s) => String(s.id) === String(wanted))) {
        how.burn = true;
        decision = await decide();
      }
    }
    const made = filmOf({ api, item, decision, how, choice, serverId: plex.account!.server!.serverId, episodes, ids });
    if (!made) throw new NoStream();
    return made;
  });
}

/** The opening the player numbered `session` is the film handed to it under `key`. */
function claim(session: number, key: string): Playing | undefined {
  const known = playing.get(session);
  if (known) return known;
  // An opening older than one already known is over: what waits under this key is the next one's.
  if (session < newest) return undefined;
  const now = pending.get(key);
  if (!now) return undefined;
  pending.delete(key);
  playing.set(session, now);
  newest = session;
  return now;
}

/**
 * Plays an item, from a press of the viewer's. Throws why it could not, in the viewer's words: show it
 * (`toast(e.message)`). With no `choice` it goes on from where the server says it was left.
 */
export async function play(id: string, choice: Choice = {}): Promise<void> {
  let made: Made;
  try {
    made = await build(id, choice);
  } catch (e) {
    log.warn('play:', String((e as Error)?.message ?? e));
    if (e instanceof ServerError && (e.status === 403 || e.status === 404)) throw new Error(t(e.status === 403 ? 'error.forbidden' : 'error.gone'));
    if (e instanceof NoStream) throw new Error(e.why ? t('error.refused', { why: e.why }) : t('error.no_stream'));
    throw new Error(e instanceof Unauthorized ? t('error.server_expired') : t('error.unreachable'));
  }
  pending.set(made.film.key, { made, choice });
  log.info(`playing ${made.method}`);
  try {
    const { session } = await player.open(made.film);
    claim(session, made.film.key);
  } catch (e) {
    pending.delete(made.film.key);
    log.warn('open:', String((e as Error)?.message ?? e));
    throw new Error(t('error.player'));
  }
}

/** `play`, for a handler: what went wrong is said in a notice instead of thrown. Answers whether it plays. */
export async function playOrSay(id: string, choice: Choice = {}): Promise<boolean> {
  try {
    await play(id, choice);
    return true;
  } catch (e) {
    void toast((e as Error).message).catch(() => {});
    return false;
  }
}

/** A film of this server chosen in the player's history or its queue: where it plays from now, or why it does not. */
export async function reopen(request: Parameters<NonNullable<import('@frameplayer/plugin').Plugin['open']>>[0]): Promise<Film | Refusal | void> {
  const { key, source, prepare, variant } = request;
  const refuse = (refusal: Refusal): Refusal | void => (prepare ? undefined : refusal);
  // A key may come from somebody else's player (`room`), and it goes into the path of a request: the server's are digits.
  if (!/^\d+$/.test(key)) return refuse({ refused: 'unavailable' });
  // Of a server they have since left, or in a room one that is not theirs.
  if (!plex.account?.server || source !== plex.account.server.serverId) return refuse({ refused: 'unavailable', action: { section: 'library' } });
  if (!plex.allowed) return refuse({ refused: 'no-access', action: { section: 'library' } });
  if (!plex.signedIn) return refuse({ refused: 'sign-in', action: { section: 'library' } });
  const choice: Choice = variant ? parseVariant(variant) : {};
  try {
    const made = await build(key, choice, { prepare, alone: !!variant });
    if (!prepare) pending.set(key, { made, choice });
    return made.film;
  } catch (e) {
    log.warn('open:', String((e as Error)?.message ?? e));
    if (e instanceof Unauthorized) return refuse({ refused: 'sign-in', action: { section: 'library' } });
    if (e instanceof NoStream) return refuse({ refused: variant ? 'no-variant' : 'unavailable' });
    if (e instanceof ServerError && e.status === 403) return refuse({ refused: 'no-access' });
    if (e instanceof ServerError && e.status === 404) return refuse({ refused: variant ? 'no-variant' : 'unavailable' });
    return refuse({ refused: 'network', action: 'retry' });
  }
}

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

function report(name: string, send: () => Promise<unknown>): Promise<unknown> {
  queued++;
  reports = reports
    .then(() => Promise.race([send(), wait(REPORT_MS)]))
    .catch((e) => log.warn(`${name}:`, String((e as Error)?.message ?? e)))
    .finally(() => queued--);
  return reports;
}

/** Where the film is, told unless the server is behind already: the next one says the same, later. */
function tick(name: string, send: () => Promise<unknown>): void {
  if (!queued) void report(name, send);
}

/** The stream did not begin: once, the server is asked for another one, converted when the file as it is was tried. */
async function recover(session: number, now: Playing): Promise<void> {
  if (now.retried) return;
  now.retried = true;
  try {
    const made = await build(now.made.film.key, now.choice, { convert: now.made.method === 'file', alone: true });
    pending.set(made.film.key, { made, choice: now.choice, retried: true });
    const { session: next } = await player.replace(session, made.film);
    claim(next, made.film.key);
    log.info(`put in again as ${made.method}`);
  } catch (e) {
    log.warn('replace:', String((e as Error)?.message ?? e));
  }
}

/** What a film of this plugin is doing, told to the server in the order it happened. */
export function playback(event: PlaybackEvent): void | Promise<void> {
  const api = plex.api;
  if (!api || !plex.signedIn || event.source !== plex.account?.server?.serverId) return;
  const now = claim(event.session, event.key);
  if (!now) return;
  const made = now.made;
  const id = made.film.key;
  const at = { id, time: toMs(event.position), duration: toMs(event.duration) || undefined };
  const tell = (state: 'playing' | 'paused' | 'stopped') => () => api.timeline(made.session, { ...at, state });
  if (event.type === 'started' || (event.type !== 'failed' && event.position > 0)) now.began = true;
  // Gone back from the end and playing on: the opening has more to say, and its stop is told again.
  if (now.ended && (event.type === 'progress' || event.type === 'resumed')) now.ended = false;
  /** The last word about the opening, which the player waits for, but not for long. */
  const last = (toTheEnd = false) => {
    const stop = async () => {
      const answer = await tell('stopped')();
      // The server makes nothing of a film gone through in a few seconds, its end or not. One that played to its end
      // in the player was watched: said so, unless the server has counted it itself.
      if (toTheEnd && answer.playbackState === 'ignore' && !answer.viewCount) await api.setWatched(id, true);
    };
    const told = report('report stop', stop).then(() => {
      // Another stream of the same film took over: the viewer is still watching it.
      if (!event.replacedBy) plex.touch();
    });
    return Promise.race([told, wait(LAST_MS)]);
  };

  switch (event.type) {
    case 'started':
      void report('report start', tell('playing'));
      return;
    case 'progress':
      tick('report progress', tell(event.paused ? 'paused' : 'playing'));
      return;
    case 'track': {
      // Kept on the server, as Plex's own apps keep it: the next device plays the same tracks.
      const { kind, place } = event.track ?? {};
      const stream = place ? (kind === 'audio' ? made.tracks.audio : made.tracks.subtitle)[place - 1] : kind === 'subtitle' && place === null ? '0' : undefined;
      const { partId } = made;
      if (stream !== undefined && partId !== undefined) void report('report track', () => api.selectStreams(partId, kind === 'audio' ? { audio: stream } : { subtitle: stream }));
      return;
    }
    case 'paused':
      void report('report pause', tell('paused'));
      return;
    case 'resumed':
      void report('report resume', tell('playing'));
      return;
    case 'failed':
      void recover(event.session, now);
      return;
    case 'ended':
      // The opening stays known until its `stopped`, which may come much later: only then is its number free.
      if (now.ended) return;
      now.ended = true;
      return last(true);
    case 'stopped':
      playing.delete(event.session);
      // It never played: nothing is told, so that where the viewer was stays.
      if (now.ended || !now.began) return;
      return last();
  }
}
