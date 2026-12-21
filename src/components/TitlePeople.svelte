<script lang="ts">
  // "Cast": the people of a title as a shelf of portraits, each a way to that person's page.
  import { t } from '@frameplayer/plugin';
  import type { Item } from '../plex/types';
  import { cast, personId, portrait } from '../lib/items';
  import type { Nav } from '../state/nav.svelte';
  import { plex } from '../state/session.svelte';

  let { item, nav }: { item: Item; nav: Nav } = $props();

  const api = $derived(plex.api!);

  /** Each person once, though they directed it and played in it: a card's `id` is no other card's. */
  const people = $derived.by(() => {
    const seen = new Set<string>();
    return cast(item).filter((p) => personId(p) && !seen.has(personId(p)) && !!seen.add(personId(p)));
  });
</script>

{#if people.length}
  <fp-shelf title={t('title.cast')} shape="poster">
    {#each people as person (personId(person))}
      <fp-card
        id={personId(person)}
        title={person.tag ?? ''}
        subtitle={person.role || t(`title.${person.job}`)}
        image={portrait(api, person)}
        onpress={() => nav.go({ kind: 'person', id: personId(person), name: person.tag ?? '', thumb: person.thumb })}
      />
    {/each}
  </fp-shelf>
{/if}
