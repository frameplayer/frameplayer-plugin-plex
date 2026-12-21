// A server's items as the plugin's pages draw them: the pictures, the lines of a card, the facts of a title.
//
// Pure: everything here turns what the server said into what a tag is given, with `api` for a picture's address
// and `t` for the plugin's own words. Nothing is asked of the server here.

import { app, t } from '@frameplayer/plugin';
import type { Api } from '../plex/api';
import type { Item, Media, Stream, Tag } from '../plex/types';
import { cut, playerSince, toSeconds } from './util';

/** A fact's colour by meaning, as `fp-card` takes it. */
export type Tone = 'normal' | 'muted' | 'accent' | 'ok' | 'warn' | 'error';
export interface Mark {
  text: string;
  tone?: Tone;
  /** An icon of the player before the text. */
  icon?: 'star';
  /** The plugin's own drawing in the place of `icon`, in a 24 by 24 box: filled shapes in colours of their own. */
  glyph?: readonly { d: string; fill?: string }[];
  /** What the icon stands for, under the pointer and for a screen reader. */
  label?: string;
}
/** A fact of a title's page: a text, or a mark as a card's. */
export type Fact = string | Mark;

/** What an `fp-card` is given for an item: spread it, `<fp-card {...card} onpress={…} />`. */
export interface CardProps {
  /** The item's id: the player brings the viewer back to the card by it. */
  id: string;
  title: string;
  subtitle?: string;
  image?: string;
  progress?: number;
  watched?: boolean;
  badge?: string;
  /** Pictures of the page the card opens, for the player to fetch while the card is in sight. */
  prefetch?: string[];
  corner?: string;
  cornertone?: Tone;
}

/**
 * How a card is drawn: `poster` (2:3, in a grid or a shelf of posters), `wide` (a frame or a backdrop, 16:9),
 * `continued` (wide, with the artwork that carries the title, as "Continue watching" shows it).
 */
export type CardShape = 'poster' | 'wide' | 'continued';

const PLAYABLE = new Set(['movie', 'episode', 'clip']);
/** Something that plays, rather than a page of other things. */
export const isPlayable = (item: Item): boolean => PLAYABLE.has(String(item.type));

/** Seen to the end: a title that was, a show or a season with nothing left. */
export const isWatched = (item: Item): boolean =>
  item.leafCount !== undefined ? item.leafCount > 0 && (item.viewedLeafCount ?? 0) >= item.leafCount : (item.viewCount ?? 0) > 0;

/** How many episodes of a show or a season are left to see. */
export const unwatchedCount = (item: Item): number => Math.max(0, (item.leafCount ?? 0) - (item.viewedLeafCount ?? 0));

const MARKED = new Set(['movie', 'show', 'season', 'episode', 'clip']);

/**
 * Which marks a title's card offers; null for what is no title of its own. One stopped in the middle takes both, as in
 * Plex's own apps: "watched" ends it, and "unwatched" forgets where it was left, which takes it out of "Continue
 * watching".
 */
export function marksFor(item: Item): { watched: boolean; unwatched: boolean } | null {
  if (!MARKED.has(String(item.type))) return null;
  if (item.leafCount !== undefined) return { watched: unwatchedCount(item) > 0, unwatched: (item.viewedLeafCount ?? 0) > 0 };
  const begun = stoppedAt(item) > 0;
  return { watched: begun || !isWatched(item), unwatched: begun || isWatched(item) };
}

/** An item as the server has it after a mark, for a list that is not read again. */
export const withMark = (item: Item, watched: boolean): Item => ({
  ...item,
  viewOffset: undefined,
  viewCount: watched ? Math.max(1, item.viewCount ?? 0) : undefined,
  ...(item.leafCount !== undefined && { viewedLeafCount: watched ? item.leafCount : 0 }),
});

/**
 * A title's page in Plex's own web app, for the viewer's browser: which server and which title, and nothing of the
 * viewer. The browser signs in by itself. Not in the server's documentation: it is the address the app itself uses.
 */
export const webPage = (serverId: string | undefined, id: string): string | undefined =>
  serverId ? `https://app.plex.tv/desktop/#!/server/${encodeURIComponent(serverId)}/details?key=${encodeURIComponent(`/library/metadata/${id}`)}` : undefined;

/** How far an item is watched, 0 to 1; undefined where there is nothing to draw. */
export function progress(item: Item): number | undefined {
  const part = (item.viewOffset ?? 0) / (item.duration || Infinity);
  return part > 0 && part < 1 ? part : undefined;
}

/** Where the viewer stopped, by the server: seconds, 0 for nothing. */
export const stoppedAt = (item: Item): number => toSeconds(item.viewOffset);

/** "S2 E5", for an episode that knows both. */
export function episodeCode(item: Item): string {
  const s = item.parentIndex;
  const e = item.index;
  if (typeof e !== 'number') return '';
  return typeof s === 'number' ? `S${s} E${e}` : `E${e}`;
}

/** "1 h 42 min", "42 min": a running time for a line of facts. */
export function runtime(ms: unknown): string {
  const minutes = Math.round(toSeconds(ms) / 60);
  if (minutes <= 0) return '';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return t('time.minutes', { m });
  return m ? t('time.hours_minutes', { h, m }) : t('time.hours', { h });
}

/** A picture for an item: `wide` a frame or a backdrop (16:9), else its poster (2:3). */
export function picture(api: Api, item: Item, wide = false): string | undefined {
  if (wide) return api.image(item.type === 'episode' ? item.thumb ?? item.art : item.art ?? item.grandparentArt ?? item.thumb, 640, 360);
  const poster = item.type === 'episode' ? item.grandparentThumb ?? item.parentThumb ?? item.thumb : item.thumb ?? item.parentThumb ?? item.composite;
  return api.image(poster, 320, 480);
}

/** The wide picture across the top of a title's page: its own backdrop, an episode's show's. */
export const backdrop = (api: Api, item: Item): string | undefined => api.image(item.art ?? item.grandparentArt, 1280, 720);

/** A person's portrait. */
export const portrait = (api: Api, person: Pick<Tag, 'thumb'>): string | undefined => api.image(person.thumb, 240, 360);

/** The two lines of a card: an episode is named by its show first, a season too. */
export function names(item: Item): { title: string; subtitle?: string } {
  if (item.type === 'episode') {
    return { title: cut(item.grandparentTitle || item.title, 300) ?? '', subtitle: cut([episodeCode(item), item.title].filter(Boolean).join(' · '), 300) };
  }
  if (item.type === 'season') return { title: cut(item.parentTitle || item.title, 300) ?? '', subtitle: cut(item.title, 300) };
  return { title: cut(item.title, 300) ?? '', subtitle: cut([item.year, item.editionTitle].filter(Boolean).join(' · '), 300) };
}

/** What plays as one line, for the player's title bar and its history. */
export function playTitle(item: Item): string {
  if (item.type === 'episode') return [item.grandparentTitle, episodeCode(item), item.title].filter(Boolean).join(' — ');
  return item.year ? `${item.title} (${item.year})` : item.title || '';
}

/**
 * The critics' score is Rotten Tomatoes' (the server says so in `ratingImage`), and is told apart the way
 * theirs is, by a drawing of our own: a red tomato for a film most critics liked (60% and up), a green splash for
 * one they did not. Not their marks, which are theirs alone.
 */
const FRESH = [
  { d: 'M3.6 14.2a8.4 7.3 0 1 0 16.8 0a8.4 7.3 0 1 0-16.8 0z', fill: '#e5392d' },
  { d: 'M12 3.6l1.2 2.5 3.6-1-2.1 2.6 3 1.7-3.9.4L12 12.1l-1.8-2.3-3.9-.4 3-1.7-2.1-2.6 3.6 1z', fill: '#3f9d3c' },
];
// A splash: a round body, the lobes around it and the drops that flew off, one shape of many circles.
const ROTTEN = [
  {
    d: 'M5.7 12.6a6.3 6.3 0 1 0 12.6 0a6.3 6.3 0 1 0 -12.6 0zM3.7 8.6a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0zM14.7 8.2a2.9 2.9 0 1 0 5.8 0a2.9 2.9 0 1 0 -5.8 0zM16.2 15.6a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0 -4.8 0zM10 19.2a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0zM3.1 16.2a2.8 2.8 0 1 0 5.6 0a2.8 2.8 0 1 0 -5.6 0zM10.1 5.2a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0 -3.8 0zM20.1 11.6a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0zM1.5 12.4a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0 -2.2 0zM7 21a1 1 0 1 0 2 0a1 1 0 1 0 -2 0z',
    fill: '#62a52b',
  },
];

/** A rating's colour, the way rating sites colour theirs. */
export const ratingTone = (rating: number): Tone => (rating >= 7 ? 'ok' : rating >= 5 ? 'warn' : 'error');

/** What a file's picture is, in the few letters a viewer chooses a version by: `4K`, `1080p`, `HDR`, `DV`. */
export function quality(media: Media | undefined): string[] {
  if (!media) return [];
  const out: string[] = [];
  const size = String(media.videoResolution ?? '').toLowerCase();
  if (size === '4k') out.push('4K');
  else if (/^\d+$/.test(size) && Number(size) >= 720) out.push(`${size}p`);
  else if (size) out.push('SD');
  // Said of the tracks, which only an item's own answer has.
  const video = media.Part?.[0]?.Stream?.find((s) => s.streamType === 1);
  if (video?.DOVIPresent) out.push('DV');
  else if (/^(smpte2084|arib-std-b67)$/.test(video?.colorTrc ?? '')) out.push('HDR');
  return out;
}

/** A picture better than Full HD, in the few letters a badge over the picture's corner has room for: `4K`, `4K HDR`. */
function betterPicture(item: Item): string | undefined {
  const better = quality(item.Media?.[0]).filter((q) => q === '4K' || q === 'HDR' || q === 'DV');
  return better.length ? better.join(' ') : undefined;
}

/** The viewers' score, out of ten; a library whose agent has one score alone calls it `rating`. */
function score(item: Item): number | undefined {
  const rating = item.audienceRating ?? (isCritics(item) ? undefined : item.rating);
  return typeof rating === 'number' && rating > 0 ? rating : undefined;
}
const isCritics = (item: Item): boolean => String(item.ratingImage ?? '').startsWith('rottentomatoes://');

/** What an `fp-card` is given for an item. */
export function cardOf(api: Api, item: Item, shape: CardShape = 'poster'): CardProps {
  const image = shape === 'continued' ? thumb(api, item) : picture(api, item, shape === 'wide');
  // What the page it opens draws and the card does not: its poster, its backdrop.
  const ahead = [picture(api, item), backdrop(api, item)].filter((address): address is string => !!address && address !== image);
  const rating = item.type === 'episode' ? undefined : score(item);
  const { title, subtitle } = names(item);
  return {
    id: item.ratingKey,
    title,
    subtitle: subtitle || undefined,
    image,
    prefetch: ahead.length ? ahead : undefined,
    progress: progress(item),
    watched: isWatched(item) || undefined,
    // A show's unwatched ones, counted; a film's picture when it is better than Full HD, over the picture's other
    // corner as the rating is over its own, rather than a coloured word before the year.
    badge: item.leafCount !== undefined && item.type !== 'playlist' ? (unwatchedCount(item) ? String(unwatchedCount(item)) : undefined) : betterPicture(item),
    corner: rating?.toFixed(1),
    cornertone: rating === undefined ? undefined : ratingTone(rating),
  };
}

/** The picture of a card of "Continue watching": a film's or a show's backdrop, then whatever picture there is. */
function thumb(api: Api, item: Item): string | undefined {
  return api.image(item.art ?? item.grandparentArt ?? item.thumb, 640, 360);
}

/** An episode as a row of its season's list. */
export function episodeRow(api: Api, episode: Item): CardProps & { text?: string } {
  return {
    id: episode.ratingKey,
    title: cut(typeof episode.index === 'number' ? `${episode.index}. ${episode.title || ''}` : episode.title, 300) ?? '',
    subtitle: runtime(episode.duration) || undefined,
    text: cut(episode.summary, 600),
    image: picture(api, episode, true),
    progress: progress(episode),
    watched: isWatched(episode) || undefined,
  };
}

/**
 * The facts of a title, each one part of a line the player draws with a dot between them: the year, the genres as
 * one fact, the running time, the age rating, the ratings, what the picture is.
 */
export function facts(item: Item): Fact[] {
  // A player before 2.0.0-beta.104 leaves a mark out of the line: there the ratings are said as texts. One before
  // 2.0.0-beta.110 draws no shapes in colour: there the critics' score is a word, coloured by what it means.
  const marks = playerSince(app.version, 104);
  const drawn = playerSince(app.version, 110);
  const out: Fact[] = [];
  if (item.year) out.push(String(item.year));
  const genres = (item.Genre ?? []).map((g) => g.tag).filter(Boolean).slice(0, 3);
  if (genres.length) out.push(genres.join(t('list.separator')));
  const length = item.type === 'show' ? '' : runtime(item.duration);
  if (length) out.push(length);
  // What the file is, beside how long it is: the facts of the film first, then whom it is for and how it is rated.
  const picture = quality(item.Media?.[0]);
  if (picture.length) out.push(picture.join(' '));
  if (item.contentRating) out.push(item.contentRating);
  const viewers = score(item);
  if (viewers !== undefined) {
    const rating = viewers.toFixed(1);
    // The player's star, yellow.
    out.push(marks ? { text: rating, icon: 'star', label: t('fact.rating') } : `★ ${rating}`);
  }
  if (typeof item.rating === 'number' && isCritics(item)) {
    const n = Math.round(item.rating * 10);
    const fresh = n >= 60;
    // Its source drawn in colour, and named under the pointer, as the star's is; the number stays a score among the others.
    if (drawn) out.push({ text: `${n}%`, glyph: fresh ? FRESH : ROTTEN, label: t('fact.critics_name') });
    else out.push(marks ? { text: t('fact.critics', { n }), tone: fresh ? 'ok' : 'error' } : t('fact.critics', { n }));
  }
  return out.slice(0, 12).map((fact) => (typeof fact === 'string' ? cut(fact, 80)! : { ...fact, text: cut(fact.text, 80)! }));
}

/** A title's tagline in the quotation marks of the viewer's language; one that came quoted is left as it is. */
function tagline(item: Item): string | undefined {
  const text = item.tagline?.trim();
  if (!text) return undefined;
  return /^["'“«„「『]/.test(text) ? text : t('title.tagline', { text });
}

/**
 * The description of a title, as long as its page takes: its tagline first, in quotation marks, a paragraph of its
 * own. The player draws the break without an empty line, so the marks are what tells the tagline from the plot.
 */
export const overview = (item: Item): string | undefined => cut([tagline(item), item.summary].filter(Boolean).join('\n\n'), 4000);

/** The name over a title's page: an episode's page is named by its show, as its card is. */
export const pageName = (item: Item): string => names(item).title;

/** "1 h 50 min" still to watch of a title the viewer stopped in; empty when there is nothing to say. */
export function remaining(item: Item): string {
  const left = (item.duration ?? 0) - (item.viewOffset ?? 0);
  return stoppedAt(item) > 0 && left > 0 ? runtime(left) : '';
}

/** The second name of a title over its page: an episode's code and name, a film's original name and its edition. */
export function secondName(item: Item): string | undefined {
  if (item.type === 'episode') return names(item).subtitle;
  const original = item.originalTitle && item.originalTitle !== item.title ? item.originalTitle : '';
  return cut([original, item.editionTitle].filter(Boolean).join(' · '), 300);
}

/** The season a show's page opens on: the one asked for, else the first with something unwatched, else the first. */
export function pickSeason(seasons: readonly Item[], wanted?: string): Item | undefined {
  return (
    seasons.find((s) => s.ratingKey === wanted) ??
    seasons.find((s) => unwatchedCount(s) > 0 && s.index !== 0) ??
    seasons.find((s) => s.index !== 0) ??
    seasons[0]
  );
}

/** A stream's name in a picker: the server's own wording, which already names language and codec. */
export const streamName = (stream: Stream): string => stream.extendedDisplayTitle || stream.displayTitle || stream.title || stream.language || `#${stream.id}`;

/** A version's name in a picker. The server has none for one: what its picture is, and how much it weighs. */
export function sourceName(media: Media): string {
  const weight = media.bitrate ? `${(media.bitrate / 1000).toFixed(1)} Mbps` : '';
  return [quality(media).join(' '), media.videoCodec?.toUpperCase(), weight].filter(Boolean).join(' · ') || `#${media.id}`;
}

/** What a person is known by on this server: the number that is the same everywhere, else the server's own. */
export const personId = (person: Tag): string => String(person.tagKey || person.id || '');

export interface Credit extends Tag {
  job: 'actor' | 'director' | 'writer';
}

/** The people of a title in the order a page shows them: who directed it, the cast, who wrote it. */
export function cast(item: Item, limit = 20): Credit[] {
  const as = (people: Tag[] | undefined, job: Credit['job']) => (people ?? []).map((person) => ({ ...person, job }));
  return [...as(item.Director, 'director'), ...as(item.Role, 'actor'), ...as(item.Writer, 'writer')].slice(0, limit);
}

/** What a card showed of an item, for the page it opens to draw while it asks the server: see `Seen`. */
export function seenOf(api: Api, item: Item): { title: string; image?: string } {
  return { title: pageName(item), image: picture(api, item) };
}
