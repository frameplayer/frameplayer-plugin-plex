<script lang="ts">
  // One library as a grid read a page at a time: sorted and filtered as the viewer set it,
  // which is remembered for the library.
  import { t } from '@frameplayer/plugin';
  import { untrack } from 'svelte';
  import { menuOf } from '../components/cardMenu';
  import type { SortBy } from '../plex/api';
  import type { Item } from '../plex/types';
  import { cardOf, isWatched, seenOf } from '../lib/items';
  import { genres, list, withMarks, type Genre } from '../state/library';
  import type { Page, PageProps } from '../state/nav.svelte';
  import { DEFAULT_VIEW, prefs, type LibraryView } from '../state/prefs.svelte';
  import { plex } from '../state/session.svelte';

  let { place, nav, memo, page }: PageProps & { page: Extract<Page, { kind: 'library' }> } = $props();

  const PAGE = 60;
  /** The most cards read again in one question when a mark moved; a longer list stays as it is. */
  const AGAIN = 300;
  const SORTS: readonly SortBy[] = ['titleSort', 'addedAt', 'originallyAvailableAt', 'audienceRating', 'lastViewedAt', 'random'];

  /** What is kept for the way back. */
  interface Keep {
    view: LibraryView;
    items: Item[];
    total: number;
    /** How many the server was asked for so far: the next page starts here. Not the number of cards, see `load`. */
    read: number;
    ended: boolean;
    /** Moves on when the cards were read again in place, so that the grid asks for the next page once more. */
    turn: number;
    revision: number;
    genres?: Genre[];
  }

  function firstView(): LibraryView {
    const saved = prefs.view(page.id);
    const view: LibraryView = page.newest ? { ...DEFAULT_VIEW, sortBy: 'addedAt', descending: true } : saved;
    if (!SORTS.includes(view.sortBy)) view.sortBy = 'titleSort';
    return view;
  }

  // svelte-ignore state_referenced_locally
  const keep: Partial<Keep> = (memo.grid ??= {});
  let view = $state.raw<LibraryView>(keep.view ?? firstView());
  let items = $state.raw<Item[]>(keep.items ?? []);
  let total = $state(keep.total ?? 0);
  let read = $state(keep.read ?? 0);
  let ended = $state(keep.ended ?? false);
  let turn = $state(keep.turn ?? 0);
  /** The first page of this view was answered: an empty grid is an answer, not a wait. */
  let answered = $state(keep.items !== undefined);
  let loading = $state(false);
  let failed = $state(false);
  let genreList = $state.raw<Genre[]>(keep.genres ?? []);
  /** Each question has a number: an answer for an earlier view never lands in a newer list. */
  let asked = 0;
  let revision = keep.revision ?? plex.revision;

  const filtering = $derived(view.unwatched || !!view.genre);
  /** What was read so far, for the grid: the view is in it, since one grid shows one view after another. */
  const cursor = $derived(ended ? undefined : [view.sortBy, view.descending, view.unwatched, view.genre, read, turn].join('|'));
  const genreChoices = $derived([
    { value: '', label: t('library.all_genres') },
    ...genreList.map((g) => ({ value: g.id, label: g.name })),
    // The one kept for the library, until the names come.
    ...(view.genre && !genreList.some((g) => g.id === view.genre) ? [{ value: view.genre, label: '…' }] : []),
  ]);

  $effect(() => {
    Object.assign(keep, { view, items: answered ? items : undefined, total, read, ended, turn, genres: genreList.length ? genreList : undefined });
  });

  const ask = (start: number, limit: number) =>
    list({ sectionId: page.id, type: page.type, start, limit, ...view, genre: view.genre || undefined });

  /** The next page, or with `fresh` the first one of the view as it is now. */
  async function load(fresh = false): Promise<void> {
    if (loading && !fresh) return;
    const mine = ++asked;
    const start = fresh ? 0 : read;
    if (fresh) {
      items = [];
      read = 0;
      ended = false;
      answered = false;
    }
    loading = true;
    failed = false;
    try {
      const part = await ask(start, PAGE);
      if (mine !== asked) return;
      // A random order is dealt anew for each page, so a title may come twice: a card stands once.
      const seen = new Set(items.map((i) => i.ratingKey));
      items = [...items, ...part.items.filter((i) => !seen.has(i.ratingKey) && !!seen.add(i.ratingKey))];
      read = start + part.items.length;
      total = part.total;
      ended = !part.items.length || read >= part.total;
      answered = true;
      if (fresh) keep.revision = revision = plex.revision;
    } catch {
      if (mine === asked) failed = true;
    } finally {
      if (mine === asked) loading = false;
    }
  }

  /** A mark moved (a film ended, one was marked watched): the cards on screen are read again, and change where they stand. */
  async function again(): Promise<void> {
    const now = plex.revision;
    // The marks set here are drawn at once, and are all that a list too long to read again, or in a random order, gets.
    items = withMarks(items, revision);
    if (!answered || loading || view.sortBy === 'random' || read > AGAIN) {
      if (view.unwatched) {
        // The server's list is as much shorter: the next page begins where this one now ends.
        const left = items.filter((i) => !isWatched(i));
        const gone = items.length - left.length;
        items = left;
        read = Math.max(0, read - gone);
        total = Math.max(0, total - gone);
      }
      keep.revision = revision = now;
      return;
    }
    const mine = ++asked;
    try {
      const part = await ask(0, Math.max(read, PAGE));
      if (mine !== asked) return;
      items = part.items;
      read = part.items.length;
      total = part.total;
      ended = !part.items.length || read >= part.total;
      turn++;
      keep.revision = revision = now;
    } catch {
      // The cards stay as they were.
    }
  }

  function change(patch: Partial<LibraryView>): void {
    view = { ...view, ...patch };
    prefs.setView(page.id, view);
    void load(true);
  }
  /** Another order: names run from A, everything else from the newest and the best. */
  const sortBy = (sort: SortBy) => change({ sortBy: sort, descending: sort !== 'titleSort' && sort !== 'random' });

  // The page's own name stands on the page; over it, whose page this is.
  $effect(() => place.title(t('section.library')));
  $effect(() => {
    place.busy(loading);
    return () => place.busy(false);
  });
  $effect(() => {
    void plex.revision;
    untrack(() => {
      if (!answered) {
        if (!loading) void load(true);
      } else if (revision !== plex.revision) void again();
    });
  });
  if (!keep.genres) {
    // svelte-ignore state_referenced_locally
    void genres(page.id, page.type)
      .then((found) => (genreList = found))
      .catch(() => {});
  }
</script>

<fp-detail title={page.name} back={t('back')} onback={nav.back}>
  <fp-row align="center">
    <fp-select
      label={t('library.sort')}
      hidelabel
      value={view.sortBy}
      choices={[
        { value: 'titleSort', label: t('library.by_name') },
        { value: 'addedAt', label: t('library.by_added') },
        { value: 'originallyAvailableAt', label: t('library.by_released') },
        { value: 'audienceRating', label: t('library.by_rating') },
        { value: 'lastViewedAt', label: t('library.by_played') },
        { value: 'random', label: t('library.by_random') },
      ]}
      onchange={(e) => sortBy(e.value as SortBy)}
    />
    <fp-button kind="quiet" label={t('library.order')} disabled={view.sortBy === 'random'} onpress={() => change({ descending: !view.descending })}>
      {view.descending ? t('library.descending') : t('library.ascending')}
    </fp-button>
    {#if genreList.length || view.genre}
      <fp-select label={t('library.genre')} hidelabel value={view.genre} choices={genreChoices} onchange={(e) => change({ genre: e.value })} />
    {/if}
    <fp-switch label={t('library.unwatched')} checked={view.unwatched} onchange={(e) => change({ unwatched: e.checked })} />
    <fp-button kind="quiet" onpress={() => nav.go({ kind: 'collections', id: page.id, name: page.name })}>{t('library.collections')}</fp-button>
  </fp-row>

  {#if failed && !items.length}
    <fp-message kind="error" title={t('error.unreachable_title')} text={t('error.unreachable')}>
      <fp-button icon="refresh" onpress={() => load(true)}>{t('again')}</fp-button>
    </fp-message>
  {:else if answered && !items.length && filtering}
    <fp-message icon="search" title={t('library.no_match_title')} text={t('library.no_match')}>
      <fp-button onpress={() => change({ unwatched: false, genre: '' })}>{t('library.clear')}</fp-button>
    </fp-message>
  {:else if answered && !items.length}
    <fp-message icon="folder" title={t('library.empty_title')} />
  {:else}
    <fp-grid label={page.name} busy={loading} page={cursor} onend={() => !loading && !ended && load()}>
      {#each items as item (item.ratingKey)}
        <fp-card {...cardOf(plex.api!, item, 'poster')} {...menuOf(item)} onpress={() => nav.go({ kind: 'item', id: item.ratingKey, seen: seenOf(plex.api!, item) })} />
      {/each}
    </fp-grid>
    {#if failed}
      <fp-row justify="center">
        <fp-button icon="refresh" onpress={() => load()}>{t('again')}</fp-button>
      </fp-row>
    {/if}
  {/if}
</fp-detail>
