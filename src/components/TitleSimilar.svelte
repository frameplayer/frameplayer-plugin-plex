<script lang="ts">
  // "More like this": titles the server finds alike, asked once and kept in the page's memo. Nothing while empty.
  import { t } from '@frameplayer/plugin';
  import { untrack } from 'svelte';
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

  function ask() {
    if (kept.similar) return;
    similar(id).then(
      (found) => {
        kept.similar = found;
        items = found;
      },
      () => {},
    );
  }
  ask();
</script>

{#if items.length}
  <fp-shelf title={t('title.similar')}>
    {#each items as other (other.ratingKey)}
      <fp-card {...cardOf(api, other)} onpress={() => nav.go({ kind: 'item', id: other.ratingKey, seen: seenOf(api, other) })} />
    {/each}
  </fp-shelf>
{/if}
