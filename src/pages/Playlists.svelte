<script lang="ts">
  // The second tab: the viewer's playlists of video.
  import { t } from '@frameplayer/plugin';
  import { untrack } from 'svelte';
  import { Kept } from '../components/BrowseKept.svelte';
  import { cardOf } from '../lib/items';
  import { playlists } from '../state/library';
  import type { PageProps } from '../state/nav.svelte';
  import { plex } from '../state/session.svelte';

  let { place, nav, memo }: PageProps = $props();

  const kept = untrack(() => new Kept(memo, 'playlists', playlists));
  // Asked again each time it is shown: a playlist is made and filled on another device.
  untrack(() => kept.attach(place, true, true));
  const items = $derived(kept.data);

  $effect(() => place.title(plex.account?.server?.serverName || t('section.library')));
</script>

{#if !items && kept.failed}
  <fp-message kind="error" title={t('error.unreachable_title')} text={t('error.unreachable')}>
    <fp-button icon="refresh" onpress={kept.load}>{t('again')}</fp-button>
  </fp-message>
{:else if items && !items.length}
  <fp-message icon="film" title={t('playlists.empty_title')} text={t('playlists.empty')} />
{:else}
  <fp-grid label={t('tab.playlists')} busy={!items}>
    {#each items ?? [] as item (item.ratingKey)}
      <fp-card {...cardOf(plex.api!, item, 'poster')} onpress={() => nav.go({ kind: 'playlist', id: item.ratingKey, name: item.title ?? '' })} />
    {/each}
  </fp-grid>
{/if}
