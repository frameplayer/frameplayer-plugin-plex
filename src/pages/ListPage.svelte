<script lang="ts">
  // A list of the viewer's own making, as one grid: what a playlist holds, or the collections of a library.
  import { t } from '@frameplayer/plugin';
  import { untrack } from 'svelte';
  import { menuOf } from '../components/cardMenu';
  import { Kept } from '../components/BrowseKept.svelte';
  import { cardOf, seenOf } from '../lib/items';
  import { collections, playlist } from '../state/library';
  import type { Page, PageProps } from '../state/nav.svelte';
  import { plex } from '../state/session.svelte';

  let { place, nav, memo, page }: PageProps & { page: Extract<Page, { kind: 'playlist' | 'collections' }> } = $props();

  const kept = untrack(() => new Kept(memo, 'items', () => (page.kind === 'playlist' ? playlist(page.id) : collections(page.id))));
  untrack(() => kept.attach(place));
  const items = $derived(kept.data);

  // The page's own name stands on the page; over it, whose page this is.
  $effect(() => place.title(t('section.library')));
</script>

<fp-detail title={page.name} subtitle={page.kind === 'collections' ? t('library.collections') : undefined} back={t('back')} onback={nav.back}>
  {#if !items && kept.failed}
    <fp-message kind="error" title={t('error.unreachable_title')} text={t('error.unreachable')}>
      <fp-button icon="refresh" onpress={kept.load}>{t('again')}</fp-button>
    </fp-message>
  {:else if items && !items.length}
    <fp-message icon="folder" title={t('library.empty_title')} />
  {:else}
    <fp-grid label={page.name} busy={!items}>
      {#each items ?? [] as item (item.ratingKey)}
        <fp-card {...cardOf(plex.api!, item, 'poster')} {...menuOf(item)} onpress={() => nav.go({ kind: 'item', id: item.ratingKey, seen: seenOf(plex.api!, item) })} />
      {/each}
    </fp-grid>
  {/if}
</fp-detail>
