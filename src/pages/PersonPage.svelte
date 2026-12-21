<script lang="ts">
  // A person: their portrait, and the films and shows of the viewer's libraries they are in. The server has no more of them.
  import { t } from '@frameplayer/plugin';
  import { menuOf } from '../components/cardMenu';
  import { Kept } from '../components/BrowseKept.svelte';
  import { cardOf, portrait, seenOf } from '../lib/items';
  import { personItems } from '../state/library';
  import type { Page, PageProps } from '../state/nav.svelte';
  import { plex } from '../state/session.svelte';

  let { place, nav, memo, page }: PageProps & { page: Extract<Page, { kind: 'person' }> } = $props();

  // svelte-ignore state_referenced_locally
  const kept = new Kept(memo, 'items', () => personItems(page.id));
  // svelte-ignore state_referenced_locally
  kept.attach(place);
  const items = $derived(kept.data);
  /** What they are in, by kind under a heading of its own, films first. */
  const groups = $derived.by(() => {
    if (!items) return [];
    const of = (type: string) => items.filter((item) => item.type === type);
    return [
      { key: 'movies', title: t('person.movies'), items: of('movie') },
      { key: 'series', title: t('person.series'), items: of('show') },
    ].filter((group) => group.items.length);
  });
  // The page's own name stands on the page; over it, whose page this is.
  $effect(() => place.title(t('section.library')));
</script>

<fp-detail
  title={page.name}
  image={portrait(plex.api!, page)}
  back={t('back')}
  onback={nav.back}
>
  {#if !items}
    {#if kept.failed}
      <fp-message kind="error" title={t('error.unreachable_title')} text={t('error.unreachable')}>
        <fp-button icon="refresh" onpress={kept.load}>{t('again')}</fp-button>
      </fp-message>
    {:else}
      <fp-spinner label={t('loading')} />
    {/if}
  {:else if !items.length}
    <fp-message icon="people" title={t('person.empty_title')} />
  {:else}
    {#each groups as group (group.key)}
      <fp-heading level={3}>{group.title}</fp-heading>
      <fp-grid label={group.title}>
        {#each group.items as item (item.ratingKey)}
          <fp-card {...cardOf(plex.api!, item, 'poster')} {...menuOf(item)} onpress={() => nav.go({ kind: 'item', id: item.ratingKey, seen: seenOf(plex.api!, item) })} />
        {/each}
      </fp-grid>
    {/each}
  {/if}
</fp-detail>
