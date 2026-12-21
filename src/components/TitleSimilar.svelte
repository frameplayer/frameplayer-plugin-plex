<script lang="ts">
  // "More like this": titles the server finds alike, kept in the page's memo and asked again when a mark moved. Nothing while empty.
  import { t } from '@frameplayer/plugin';
  import { untrack } from 'svelte';
  import { menuOf } from './cardMenu';
  import type { Item } from '../plex/types';
  import { cardOf, seenOf } from '../lib/items';
  import { similar } from '../state/library';
  import type { Memo, Nav } from '../state/nav.svelte';
  import { plex } from '../state/session.svelte';

  let { id, nav, memo }: { id: string; nav: Nav; memo: Memo } = $props();
  // The page's keep is one object for as long as the page is shown.
  const kept = untrack(() => memo);

  const api = $derived(plex.api!);
  let items = $state.raw<Item[]>(kept.similar ?? []);

  /** The newest question: an older answer is not drawn over a newer one. */
  let asked = 0;
  function ask(revision: number) {
    const mine = ++asked;
    similar(id).then(
      (found) => {
        // Nothing where there was something is a server that could not say: what is shown stays.
        if (mine !== asked || (!found.length && items.length)) return;
        kept.similar = found;
        kept.similarAt = revision;
        items = found;
      },
      () => {},
    );
  }
  // Once, and again when a title of it may have been watched since.
  $effect(() => {
    const now = plex.revision;
    untrack(() => {
      if (kept.similarAt !== now) ask(now);
    });
  });
</script>

{#if items.length}
  <fp-shelf title={t('title.similar')}>
    {#each items as other (other.ratingKey)}
      <fp-card {...cardOf(api, other)} {...menuOf(other)} onpress={() => nav.go({ kind: 'item', id: other.ratingKey, seen: seenOf(api, other) })} />
    {/each}
  </fp-shelf>
{/if}
