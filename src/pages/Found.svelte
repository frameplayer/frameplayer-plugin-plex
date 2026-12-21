<script lang="ts">
  // What the server found for the words typed into the player's search field: people, then titles.
  import { t } from '@frameplayer/plugin';
  import { menuOf } from '../components/cardMenu';
  import { Kept } from '../components/BrowseKept.svelte';
  import { cardOf, personId, portrait, seenOf } from '../lib/items';
  import { search } from '../state/library';
  import type { PageProps } from '../state/nav.svelte';
  import { plex } from '../state/session.svelte';

  let { place, nav, memo, query }: PageProps & { query: string } = $props();

  // The page is made anew for other words, and its keep with it; the words are kept beside the answer all the same.
  // svelte-ignore state_referenced_locally
  if (memo.query !== query) {
    // svelte-ignore state_referenced_locally
    delete memo.result;
    // svelte-ignore state_referenced_locally
    memo.query = query;
  }
  // svelte-ignore state_referenced_locally
  const kept = new Kept(memo, 'result', () => search(query));
  // Coming back from a title does not search again, unless a mark moved meanwhile: the ticks on the cards.
  // svelte-ignore state_referenced_locally
  kept.attach(place);
  const result = $derived(kept.data);

  $effect(() => place.title(t('search.title', { query })));
</script>

{#if !result}
  {#if kept.failed}
    <fp-message kind="error" title={t('error.unreachable_title')} text={t('error.unreachable')}>
      <fp-button icon="refresh" onpress={kept.load}>{t('again')}</fp-button>
    </fp-message>
  {:else}
    <fp-spinner label={t('loading')} />
  {/if}
{:else if !result.items.length && !result.people.length}
  <fp-message icon="search" title={t('search.empty_title')} text={t('search.empty', { query })} />
{:else}
  <fp-stack gap="l">
    {#if result.people.length}
      <fp-shelf title={t('search.people')} shape="square">
        {#each result.people as person (personId(person))}
          <fp-card
            id={personId(person)}
            title={person.tag ?? ''}
            image={portrait(plex.api!, person)}
            onpress={() => nav.go({ kind: 'person', id: personId(person), name: person.tag ?? '', thumb: person.thumb })}
          />
        {/each}
      </fp-shelf>
    {/if}
    {#if result.items.length}
      <fp-grid label={t('search.titles')}>
        {#each result.items as item (item.ratingKey)}
          <fp-card {...cardOf(plex.api!, item, 'poster')} {...menuOf(item)} onpress={() => nav.go({ kind: 'item', id: item.ratingKey, seen: seenOf(plex.api!, item) })} />
        {/each}
      </fp-grid>
    {/if}
  </fp-stack>
{/if}
