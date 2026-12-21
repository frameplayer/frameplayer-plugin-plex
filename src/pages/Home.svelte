<script lang="ts">
  // The first tab: what is under way and next, the libraries, and the newest of each library.
  import { app, t } from '@frameplayer/plugin';
  import { untrack } from 'svelte';
  import { menuOf } from '../components/cardMenu';
  import { Kept } from '../components/BrowseKept.svelte';
  import type { Directory, Item } from '../plex/types';
  import { cardOf, seenOf } from '../lib/items';
  import { playerSince } from '../lib/util';
  import { home, itemsAhead, libraries } from '../state/library';
  import type { PageProps } from '../state/nav.svelte';
  import { playOrSay } from '../state/playing';
  import { plex } from '../state/session.svelte';

  let { place, nav, memo }: PageProps = $props();

  // svelte-ignore state_referenced_locally
  const kept = new Kept(memo, 'data', home);
  // svelte-ignore state_referenced_locally
  kept.attach(place, true, true);
  const data = $derived(kept.data);

  // The way into the libraries, asked on its own and drawn as soon as the server names them: a slow "Continue
  // watching" or "Latest" does not hold back the way to all films. The home page's own answer names them too.
  let views = $state.raw<Directory[] | null>(untrack(() => (memo.libraries as Directory[] | undefined) ?? null));
  $effect(() => {
    if (views) return;
    let gone = false;
    libraries().then(
      (found) => {
        if (gone) return;
        memo.libraries = found;
        views = found;
      },
      () => {},
    );
    return () => {
      gone = true;
    };
  });
  const shelfOfLibraries = $derived(data?.libraries ?? views ?? []);
  const playsFromCard = playerSince(app.version, 104);
  /** Nothing begun and nothing new: said under the libraries, which stay the way in. */
  const empty = $derived(!!data && !data.underWay.length && !data.latest.length);

  $effect(() => place.title(plex.account?.server?.serverName || t('section.library')));

  // What its cards open, asked ahead: a title's page is drawn whole at once, not from the card while it waits.
  $effect(() => {
    if (data) void itemsAhead([...data.underWay, ...data.latest.flatMap((row) => row.items)].map((item) => item.ratingKey));
  });
</script>

<!-- A card of what goes on: it opens the title's page, and the button on its picture plays it. A player before
     2.0.0-beta.104 draws no such button, so there the card itself plays. -->
{#snippet going(item: Item)}
  {#if playsFromCard}
    <fp-card {...cardOf(plex.api!, item, 'continued')} {...menuOf(item)} onpress={() => nav.go({ kind: 'item', id: item.ratingKey, seen: seenOf(plex.api!, item) })} onplay={() => playOrSay(item.ratingKey)} />
  {:else}
    <fp-card {...cardOf(plex.api!, item, 'continued')} {...menuOf(item)} onpress={() => playOrSay(item.ratingKey)} />
  {/if}
{/snippet}

{#if !data && !views}
  {#if kept.failed}
    <fp-message kind="error" title={t('error.unreachable_title')} text={t('error.unreachable')}>
      <fp-button icon="refresh" onpress={kept.load}>{t('again')}</fp-button>
    </fp-message>
  {:else}
    <fp-spinner label={t('loading')} />
  {/if}
{:else}
  <fp-stack gap="l">
    <!-- What is under way first: going on with it is what the page is opened for most often. -->
    {#if data?.underWay.length}
      <fp-shelf title={t('home.continue')} shape="wide">
        {#each data.underWay as item (item.ratingKey)}
          {@render going(item)}
        {/each}
      </fp-shelf>
    {/if}
    <!-- Then the way into each library: a film one is looking for is a press away, with no tab of its own. -->
    {#if shelfOfLibraries.length}
      <fp-shelf title={t('tab.libraries')} shape="wide">
        {#each shelfOfLibraries as library (library.key)}
          <fp-card
            id={`library-${library.key}`}
            title={library.title ?? ''}
            image={plex.api!.libraryImage(library, 640, 360)}
            onpress={() => nav.go({ kind: 'library', id: library.key!, name: library.title ?? '', type: library.type! })}
          />
        {/each}
      </fp-shelf>
    {/if}
    {#if !data}
      {#if kept.failed}
        <fp-message kind="error" title={t('error.unreachable_title')} text={t('error.unreachable')}>
          <fp-button icon="refresh" onpress={kept.load}>{t('again')}</fp-button>
        </fp-message>
      {:else}
        <fp-spinner label={t('loading')} />
      {/if}
    {:else}
      {#if empty}
        <fp-message icon="film" title={t('home.empty_title')} text={t('home.empty')} />
      {/if}
      {#each data.latest as row (row.library.key)}
        {@const library = row.library}
        <fp-shelf
          title={t('home.latest', { name: library.title ?? '' })}
          more={t('all')}
          onmore={() => nav.go({ kind: 'library', id: library.key!, name: library.title ?? '', type: library.type!, newest: true })}
        >
          {#each row.items as item (item.ratingKey)}
            <fp-card {...cardOf(plex.api!, item, 'poster')} {...menuOf(item)} onpress={() => nav.go({ kind: 'item', id: item.ratingKey, seen: seenOf(plex.api!, item) })} />
          {/each}
        </fp-shelf>
      {/each}
    {/if}
  </fp-stack>
{/if}
