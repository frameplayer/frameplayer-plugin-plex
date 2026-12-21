// Which title an item is in the public catalogs (`Film.ids`). Pure.

import type { FilmIds } from '@frameplayer/plugin';
import type { Item } from '../plex/types';

/** An item's numbers in the catalogs: from its `Guid`s, else from the name an older agent gave it. */
function numbersOf(item: Item | undefined) {
  const said = new Map<string, string>();
  for (const { id } of item?.Guid ?? []) {
    const [, catalog, number] = /^(\w+):\/\/([^/?]+)/.exec(id ?? '') ?? [];
    if (catalog) said.set(catalog, number);
  }
  // `com.plexapp.agents.imdb://tt0056923?lang=en`, `com.plexapp.agents.hama://anidb-4932?lang=en`.
  const [, agent, rest] = /^com\.plexapp\.agents\.(\w+):\/\/([^/?]+)/.exec(item?.guid ?? '') ?? [];
  if (agent === 'imdb' && !said.has('imdb')) said.set('imdb', rest);
  if (agent === 'themoviedb' && !said.has('tmdb')) said.set('tmdb', rest);
  if (agent === 'hama' && rest.startsWith('anidb-')) said.set('anidb', rest.slice(6));
  const number = (name: string) => {
    const id = said.get(name) ?? '';
    return /^[1-9]\d{0,8}$/.test(id) ? Number(id) : undefined;
  };
  const only = (ids: FilmIds) => {
    const given = Object.entries(ids).filter(([, id]) => id !== undefined);
    return given.length ? (Object.fromEntries(given) as FilmIds) : undefined;
  };
  const imdb = said.get('imdb') ?? '';
  return {
    /** One season of an anime, or a part of one. */
    entry: only({ mal: number('mal'), anilist: number('anilist'), anidb: number('anidb') }),
    /** A film, or a whole series. */
    whole: only({ tmdb: number('tmdb'), imdb: /^tt\d{1,12}$/.test(imdb) ? imdb : undefined }),
  };
}

/**
 * Which title it is in the public catalogs: the player finds the openings and the credits other viewers marked by
 * it. Undefined where the numbers would be another episode's, since a wrong opening is worse than none. An episode
 * goes by its show's numbers; an anime's entry is one season, so it stands for the show's first alone.
 */
export function idsOf(item: Item, show?: Item): FilmIds | undefined {
  if (item.type === 'movie') {
    const { whole, entry } = numbersOf(item);
    return whole ?? entry;
  }
  const { parentIndex: season, index: episode } = item;
  // The specials are numbered differently everywhere.
  if (item.type !== 'episode' || !season || !episode) return undefined;
  const { entry, whole } = numbersOf(show);
  if (entry && season === 1) return { ...entry, episode };
  const reordered = /dvd|absolute/i.test(show?.showOrdering ?? '');
  return whole && !reordered ? { ...whole, season, episode } : undefined;
}
