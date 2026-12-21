// What the pages ask of the server: each answer already in the shape a page draws.
//
// Every function throws when the server did not answer; one that the server refused for the sign-in has already taken
// the viewer back to the choice of a server (`plex.ask`), and the section shows that page by itself.

import { Unauthorized, type Api, type Listing } from '../plex/api';
import type { Container, Directory, Item } from '../plex/types';
import { personId, withMark } from '../lib/items';
import { plex } from './session.svelte';

/** Libraries the plugin shows: what holds video. Music and photos are left to their own players. */
const SHOWN = new Set(['movie', 'show']);

export interface Home {
  libraries: Directory[];
  underWay: Item[];
  latest: { library: Directory; items: Item[] }[];
}

const itemsOf = (container: Container | null): Item[] => container?.Metadata ?? [];
/** For an answer a page does without. A sign-in the server refused is not one: `plex.ask` renews it and asks everything again. */
export const without = (e: unknown): null => {
  if (e instanceof Unauthorized) throw e;
  return null;
};
const viewer = () => `${plex.account?.server?.serverId}|${plex.account?.userName}`;

/** The question for the libraries while it is under way: the home page and its first shelf ask it once between them. */
let librariesAsked: { of: string; answer: Promise<Directory[]> } | null = null;

export function libraries(): Promise<Directory[]> {
  const of = viewer();
  if (librariesAsked?.of === of) return librariesAsked.answer;
  const asked = { of, answer: plex.ask(async (api) => ((await api.libraries()).Directory ?? []).filter((l) => l.key && SHOWN.has(String(l.type)))) };
  librariesAsked = asked;
  const done = () => {
    if (librariesAsked === asked) librariesAsked = null;
  };
  asked.answer.then(done, done);
  return asked.answer;
}

/** The home page: what is under way and next, and the newest of each library. A row the server refused is left out. */
export function home(): Promise<Home> {
  return plex.ask(async (api) => {
    const [hubs, all] = await Promise.all([api.continueWatching().catch(without), libraries()]);
    const fresh = all.filter((l) => !l.hidden).slice(0, 8);
    const latest = await Promise.all(fresh.map((l) => api.items({ sectionId: l.key!, type: l.type!, limit: 16, sortBy: 'addedAt', descending: true }).catch(without)));
    return {
      libraries: all,
      underWay: (hubs?.Hub ?? []).flatMap((hub) => hub.Metadata ?? []),
      latest: fresh.map((library, i) => ({ library, items: itemsOf(latest[i]) })).filter((row) => row.items.length),
    };
  });
}

export interface Page {
  items: Item[];
  total: number;
}

/** A part of a library. */
export function list(listing: Listing): Promise<Page> {
  return plex.ask(async (api) => {
    const page = await api.items(listing);
    const items = itemsOf(page);
    return { items, total: page.totalSize ?? (listing.start ?? 0) + items.length };
  });
}

export interface Genre {
  id: string;
  name: string;
}

/** The genres there are in a library. */
export function genres(sectionId: string, type: string): Promise<Genre[]> {
  return plex.ask(async (api) => ((await api.genres(sectionId, type)).Directory ?? []).map((g) => ({ id: g.key ?? '', name: g.title ?? '' })).filter((g) => g.id && g.name));
}

/**
 * Items asked for, by id, for the account and the revision they were asked at: a page opened from a card the home
 * asked ahead (`itemsAhead`) is drawn at once. A revision is what the server knows of the viewer moving (a film
 * ended, a mark set), so what is kept is never older than the viewer's own last change.
 */
const asked = new Map<string, { item: Promise<Item>; value?: Item }>();
let askedOf = '';
const ITEMS_AHEAD = 40;
const ITEMS_AT_ONCE = 3;
const KEPT_ITEMS = 200;

function keptItems() {
  const of = `${viewer()}|${plex.revision}`;
  if (of !== askedOf) {
    asked.clear();
    askedOf = of;
  }
  return asked;
}

/** An item with everything its page shows: people, versions, chapters. */
export async function itemOf(api: Api, id: string): Promise<Item> {
  const found = itemsOf(await api.item(id))[0];
  if (!found) throw new Error('the server answered without the item');
  return found;
}

/** An item, the one asked for already when there is one; `fresh` asks the server again and keeps its answer instead. */
export function item(id: string, fresh = false): Promise<Item> {
  const kept = keptItems();
  const had = kept.get(id);
  if (had && !fresh) return had.item;
  const entry: { item: Promise<Item>; value?: Item } = { item: plex.ask((api) => itemOf(api, id)) };
  entry.item.then(
    (value) => (entry.value = value),
    () => kept.get(id) === entry && kept.delete(id),
  );
  if (kept.size >= KEPT_ITEMS) kept.delete(kept.keys().next().value!);
  kept.set(id, entry);
  return entry.item;
}

/** An item already answered, for a page to draw at once; null when it is still to be asked. */
export function itemNow(id: string): Item | null {
  return keptItems().get(id)?.value ?? null;
}

/** The items of the cards a page shows, asked a few at a time, so that the page each opens is drawn at once. */
export async function itemsAhead(ids: readonly string[]): Promise<void> {
  const kept = keptItems();
  const wanted = [...new Set(ids)].filter((id) => id && !kept.has(id)).slice(0, ITEMS_AHEAD);
  // The ids are of this server, this account and what it knew: none of them is asked once any of that changed (a
  // sign-out and another sign-in while the queue went on).
  const of = askedOf;
  let next = 0;
  const one = async () => {
    while (next < wanted.length) {
      keptItems();
      if (askedOf !== of) return;
      await item(wanted[next++]).catch(() => {});
    }
  };
  await Promise.all(Array.from({ length: ITEMS_AT_ONCE }, one));
}

/** What of the viewer's libraries a person is in: films and shows. */
export function personItems(id: string): Promise<Item[]> {
  return plex.ask(async (api) => itemsOf(await api.personItems(id)).filter((i) => i.type === 'movie' || i.type === 'show'));
}

export interface ShowPage {
  show: Item;
  seasons: Item[];
  /** The episode to watch next; the first one when the server names none; null for a show without episodes. */
  next: Item | null;
}

export function show(id: string): Promise<ShowPage> {
  return plex.ask(async (api) => {
    const [show, seasons] = await Promise.all([itemOf(api, id), api.children(id)]);
    const deck = show.OnDeck?.Metadata;
    let next: Item | null = (Array.isArray(deck) ? deck[0] : deck) ?? null;
    // Seen to its end, the server names nothing: the page still has a way to play it, from its first episode.
    if (!next?.ratingKey) {
      const all = itemsOf(await api.allEpisodes(id).catch(without));
      next = all.find((e) => e.parentIndex !== 0) ?? all[0] ?? null;
    }
    return { show, seasons: itemsOf(seasons), next };
  });
}

export function episodes(seasonId: string): Promise<Item[]> {
  return plex.ask(async (api) => itemsOf(await api.children(seasonId)));
}

/** Titles like this one; none when the server cannot say. */
export function similar(id: string): Promise<Item[]> {
  return plex.ask(async (api) => itemsOf(await api.similar(id).catch(without)));
}

/** What a collection holds, in the collection's own order. */
export function collection(id: string): Promise<Item[]> {
  return plex.ask(async (api) => itemsOf(await api.collectionItems(id)));
}

/** The collections of a library. */
export function collections(sectionId: string): Promise<Item[]> {
  return plex.ask(async (api) => itemsOf(await api.collections(sectionId)));
}

export function playlists(): Promise<Item[]> {
  return plex.ask(async (api) => itemsOf(await api.playlists()));
}

/** What a playlist holds, once each: a title may stand in it twice, a card's id may not. */
export function playlist(id: string): Promise<Item[]> {
  return plex.ask(async (api) => [...new Map(itemsOf(await api.playlistItems(id)).map((i) => [i.ratingKey, i])).values()]);
}

const FOUND = new Set(['movie', 'show', 'episode', 'collection']);
const PEOPLE = new Set(['actor', 'director']);

export function search(words: string): Promise<{ items: Item[]; people: Directory[] }> {
  return plex.ask(async (api) => {
    const hubs = (await api.search(words)).Hub ?? [];
    const items = new Map<string, Item>();
    // One person of several libraries, or one who directed a film and played in it, is found once for each.
    const people = new Map<string, Directory>();
    for (const hub of hubs) {
      if (FOUND.has(String(hub.type))) for (const i of hub.Metadata ?? []) items.set(i.ratingKey, i);
      if (PEOPLE.has(String(hub.type))) for (const p of hub.Directory ?? []) if (p.thumb && personId(p)) people.set(personId(p), p);
    }
    return { items: [...items.values()], people: [...people.values()] };
  });
}

/** Marks a title seen or not. The pages that show it ask again (`plex.revision`). */
export async function setWatched(id: string, watched: boolean): Promise<void> {
  await plex.ask((api) => api.setWatched(id, watched));
  marked.set(id, { watched, revision: plex.revision + 1 });
  plex.touch();
}

/** The marks set here, each with the revision it made. */
const marked = new Map<string, { watched: boolean; revision: number }>();

/** The items with the marks set since `revision`: for a list that is not read again, or not yet. */
export function withMarks(items: Item[], revision: number): Item[] {
  return items.map((item) => {
    const mark = marked.get(item.ratingKey);
    return mark && mark.revision > revision ? withMark(item, mark.watched) : item;
  });
}
