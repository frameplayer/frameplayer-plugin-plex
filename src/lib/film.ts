// What the player is handed for one film, made from the server's answer about it (the decision).
//
// Pure: the item, the server's decision and the viewer's choice in; the film for `player.open` (or for `open`'s
// answer) and what the server is told about its playback out. Nothing is asked here.

import type { Film, FilmIds, FilmVariant, QueuedFilm } from '@frameplayer/plugin';
import { decided, type Api, type Playing } from '../plex/api';
import type { Container, Item, Marker, Media, Stream } from '../plex/types';
import { episodeCode, playTitle, sourceName, stoppedAt, streamName } from './items';
import { toSeconds } from './util';

/** What the viewer chose for one playing. Everything left out is the server's default. */
export interface Choice {
  /** `false`: from the beginning, whatever anybody remembers. */
  resume?: boolean;
  /** A soundtrack, by its stream's id on the server. */
  audio?: string;
  /** A subtitle track by its stream's id on the server, or `'off'`. */
  subtitle?: string;
  /** A version of the film, by its media's id. */
  mediaId?: string;
}

/** What is remembered of a film that plays, to tell the server about it. */
export interface Made {
  film: Film;
  session: string;
  /** The file as it is, or a stream the server makes. */
  method: 'file' | 'stream';
  /** The file whose tracks these are. */
  partId?: number | string;
  /** The server's id of each track the player counts, in the player's order: its place from 1 is the index here plus one. */
  tracks: { audio: string[]; subtitle: string[] };
}

/** The version chosen, else the first: what the server lists first is what it plays. */
export function mediaOf(item: Item, mediaId?: string): { media: Media | undefined; index: number } {
  const all = item.Media ?? [];
  const at = mediaId === undefined ? 0 : all.findIndex((m) => String(m.id) === mediaId);
  return { media: all[at], index: at };
}

/** The soundtracks and the subtitles of a version, by where they are. */
export function tracksOf(media: Media | undefined) {
  const streams = media?.Part?.[0]?.Stream ?? [];
  const inFile = (type: number) => streams.filter((s) => s.streamType === type && !s.key).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const inside = inFile(3);
  /** Files beside it. */
  const beside = streams.filter((s) => s.streamType === 3 && !!s.key);
  return { audio: inFile(2), inside, beside, subtitles: [...inside, ...beside] };
}

/** A subtitle file the player reads: a text. The pictures of a DVD are two files, which it is not given. */
const isText = (stream: Stream) => /^(srt|subrip|ass|ssa|vtt|webvtt|smi|ttml)$/.test(String(stream.codec ?? '').toLowerCase());

/** A film's id among its `variants`: the version, and in a converted stream the soundtrack too. */
export const variantId = (mediaId: string | number, audio?: string | number): string => (audio === undefined ? String(mediaId) : `${mediaId}|a${audio}`);

/** The version and the soundtrack a variant's id names. */
export function parseVariant(id: string): Pick<Choice, 'mediaId' | 'audio'> {
  const [mediaId, audio] = id.split('|a');
  return audio ? { mediaId, audio } : { mediaId };
}

/** The opening and the credits, where the server knows them. */
export function skipOf(markers: readonly Marker[] | undefined): Film['skip'] {
  const span = (type: string) => {
    const found = markers?.find((m) => m.type === type);
    const start = toSeconds(found?.startTimeOffset);
    const end = toSeconds(found?.endTimeOffset);
    return found && end > start ? { start, end } : undefined;
  };
  const intro = span('intro');
  const credits = span('credits');
  return intro || credits ? { ...(intro && { intro }), ...(credits && { credits }) } : undefined;
}

/** An episode as the player's queue names it. */
export const queued = (episode: Item): QueuedFilm => ({ key: episode.ratingKey, title: [episodeCode(episode), episode.title].filter(Boolean).join(' · ') || undefined });

export interface FilmInput {
  api: Api;
  /** The item, with its versions, chapters and markers. */
  item: Item;
  /** The server's answer; null for a film the player only reads the ends of, which is given as the file it is. */
  decision: Container | null;
  /** How it was asked for. */
  how: Playing;
  choice?: Choice;
  /** The film's `source`: which server, since two servers have films under the same ids. Never its address. */
  serverId: string;
  /** An episode's show, in its order. */
  episodes?: readonly Item[];
  ids?: FilmIds;
}

/** The film and what its reports need; null when the server has nothing of it for this player. */
export function filmOf({ api, item, decision, how, choice = {}, serverId, episodes, ids }: FilmInput): Made | null {
  const { media } = mediaOf(item, choice.mediaId);
  const part = media?.Part?.[0];
  // Nobody was asked for a stream, and there is no one file to read.
  if (!media || !part || (!decision && how.joined)) return null;
  // What it answered of the version asked for: the decision holds a part of the item's own answer.
  const whole = decision ? decided(decision)?.Part?.[0]?.decision === 'directplay' : true;
  if (whole && !part.key) return null;
  const { audio, inside, beside } = tracksOf(media);

  // Played as the file it is, with every track in it; else as the one stream the server makes, which has none of the
  // film's own subtitles. The files beside it go with either.
  const files = beside.filter(isText).slice(0, 32);
  // The player counts the film's own tracks first, then the files in their order.
  const counted = [...(whole ? inside : []), ...files];
  const place = (list: readonly Stream[], id: string | number | undefined) => {
    const at = list.findIndex((s) => String(s.id) === String(id));
    return at < 0 ? undefined : at + 1;
  };

  const film: Film = {
    key: item.ratingKey,
    source: serverId,
    // Watched together: the item's number and the server's own name (not its address) are the same for everybody the
    // server is shared with, and open nothing without an account there.
    shareable: true,
    url: whole ? api.fileUrl(part) : api.streamUrl(item.ratingKey, how),
    title: playTitle(item),
    headers: api.streamHeaders(how.session),
  };
  // An episode's season: a soundtrack chosen in one episode is chosen in the next.
  const group = item.type === 'episode' ? item.parentRatingKey || item.grandparentRatingKey : undefined;
  if (group) film.group = group;

  if (choice.resume === false) film.startAt = 0;
  else {
    const at = stoppedAt(item);
    const when = (item.lastViewedAt ?? 0) * 1000;
    // "From the start" is said too when the server knows when: seen to its end elsewhere since the player's own record.
    if (at > 0 || when) film.resume = when ? { position: at, updatedAt: when } : { position: at };
  }

  // Tracks are named only where the viewer chose, or the server's choice for them is not the file's own first:
  // otherwise the player's memory of the season decides.
  const plays = choice.audio ?? audio.find((s) => s.selected)?.id;
  if (whole) {
    const own = audio.find((s) => s.default) ?? audio[0];
    if (choice.audio !== undefined || (plays !== undefined && own && plays !== own.id)) {
      const at = place(audio, plays);
      if (at) film.audio = at;
    }
  }
  if (choice.subtitle === 'off') film.subtitle = false;
  else {
    const at = place(counted, choice.subtitle ?? [...inside, ...beside].find((s) => s.selected)?.id);
    if (at) film.subtitle = at;
    // Drawn into the picture already: a file beside the film must not be drawn over it.
    else if (!whole && how.burn) film.subtitle = false;
  }
  if (files.length) {
    film.subtitles = files.map((stream) => ({
      url: api.subtitleUrl(stream.key!),
      title: streamName(stream),
      ...(stream.languageCode && { lang: stream.languageCode }),
    }));
  }

  const chapters = (item.Chapter ?? []).map((c) => ({ start: toSeconds(c.startTimeOffset), ...(c.tag && { title: c.tag }) })).slice(0, 500);
  if (chapters.length > 1) film.chapters = chapters;
  const skip = skipOf(item.Marker);
  if (skip) film.skip = skip;
  if (ids) film.ids = ids;

  // The film's other streams, for the player's audio menu: its versions, and the soundtracks of a converted
  // stream, which carries one of them.
  const versions = item.Media ?? [];
  const variants: FilmVariant[] = [];
  if (!whole && audio.length > 1) {
    for (const stream of audio) variants.push({ id: variantId(media.id, stream.id), label: streamName(stream), ...(stream.languageCode && { lang: stream.languageCode }) });
    for (const version of versions) if (version.id !== media.id) variants.push({ id: variantId(version.id), label: sourceName(version) });
    film.variant = variantId(media.id, place(audio, plays) ? plays : audio[0].id);
  } else if (versions.length > 1) {
    for (const version of versions) variants.push({ id: variantId(version.id), label: sourceName(version) });
    film.variant = variantId(media.id);
  }
  if (variants.length > 1) film.variants = variants.slice(0, 64);
  else delete film.variant;

  if (episodes?.some((e) => e.ratingKey === item.ratingKey)) film.episodes = episodes.slice(0, 5000).map(queued);

  return {
    film,
    session: how.session,
    method: whole ? 'file' : 'stream',
    partId: part.id,
    tracks: { audio: whole ? audio.map((s) => String(s.id)) : [], subtitle: counted.map((s) => String(s.id)) },
  };
}
