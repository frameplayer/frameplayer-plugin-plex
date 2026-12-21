<script lang="ts">
  // A show's page: the episode to watch next, its marks, its seasons across and the chosen season's episodes
  // under them, then its people and what is like it.
  import { t } from '@frameplayer/plugin';
  import { onDestroy, untrack } from 'svelte';
  import { menuOf } from '../components/cardMenu';
  import { Marks } from '../components/Marks.svelte';
  import TitleMarks from '../components/TitleMarks.svelte';
  import TitlePeople from '../components/TitlePeople.svelte';
  import TitleSimilar from '../components/TitleSimilar.svelte';
  import type { Item } from '../plex/types';
  import { backdrop, episodeCode, episodeRow, facts, overview, pickSeason, picture, secondName, stoppedAt } from '../lib/items';
  import { episodes as askEpisodes, show as askShow, type ShowPage as Show } from '../state/library';
  import type { PageProps } from '../state/nav.svelte';
  import { playOrSay } from '../state/playing';
  import { plex } from '../state/session.svelte';

  /** `season`: the season to open on, when the viewer came by a season's card. */
  let { place, nav, memo, id, season = undefined }: PageProps & { id: string; season?: string } = $props();
  // The page's keep is one object for as long as the page is shown.
  const kept = untrack(() => memo);

  const api = $derived(plex.api!);

  // Everything read is kept in the memo, with the revision it was read at: coming back draws at once.
  let data = $state.raw<Show | null>(kept.show ?? null);
  let failed = $state(false);
  /** The season shown: the one the viewer chose, else the one the page opened on. */
  let chosen = $state<string | undefined>(kept.season);
  /** Each season's episodes, once read. */
  let lists = $state.raw<Record<string, Item[]>>(kept.episodes ?? {});
  const readAt: Record<string, number> = (kept.episodesAt ??= {});
  /** The season whose episodes could not be read. */
  let listFailed = $state<string | undefined>(undefined);

  let waiting = false;
  let gone = false;
  let asked = 0;
  /** The newest question about each season. */
  const askedOf: Record<string, number> = {};

  async function load() {
    const mine = ++asked;
    const at = plex.revision;
    failed = false;
    if (!data) {
      waiting = true;
      place.busy(true);
    }
    try {
      const answer = await askShow(id);
      if (gone || mine !== asked) return;
      kept.show = answer;
      kept.showAt = at;
      data = answer;
      if (!answer.seasons.some((s) => s.ratingKey === chosen)) pick(pickSeason(answer.seasons, season)?.ratingKey);
    } catch {
      if (gone || mine !== asked) return;
      if (!data) failed = true;
    } finally {
      if (!gone && mine === asked && waiting) {
        waiting = false;
        place.busy(false);
      }
    }
  }

  function pick(seasonId: string | undefined) {
    chosen = seasonId;
    kept.season = seasonId;
  }

  /** Reads a season's episodes into its own place: an answer for a season the viewer has left is kept, not drawn. */
  async function loadEpisodes(seasonId: string) {
    const mine = (askedOf[seasonId] = (askedOf[seasonId] ?? 0) + 1);
    const at = plex.revision;
    if (listFailed === seasonId) listFailed = undefined;
    try {
      const answer = await askEpisodes(seasonId);
      if (gone || mine !== askedOf[seasonId]) return;
      readAt[seasonId] = at;
      lists = { ...lists, [seasonId]: answer };
      kept.episodes = lists;
    } catch {
      if (gone || mine !== askedOf[seasonId]) return;
      if (!lists[seasonId]) listFailed = seasonId;
    }
  }

  // The first time, and each time what the server knows of the viewer changed: an episode ended, a mark was set.
  $effect(() => {
    const now = plex.revision;
    untrack(() => {
      if (!data || kept.showAt !== now) void load();
    });
  });
  $effect(() => {
    const now = plex.revision;
    const seasonId = chosen;
    untrack(() => {
      if (seasonId && readAt[seasonId] !== now) void loadEpisodes(seasonId);
    });
  });
  // The page's own name stands on the page; over it, whose page this is.
  $effect(() => place.title(t('section.library')));
  onDestroy(() => {
    gone = true;
    if (waiting) place.busy(false);
  });

  const list = $derived(chosen ? lists[chosen] : undefined);
  // Drawn only once the show is known.
  const marks = new Marks(() => data!.show);

  /** What is being asked to play: the next episode's button, or an episode's row. */
  let opening = $state('');
  async function play(episode: Item, from: 'next' | 'row') {
    if (opening) return;
    opening = from;
    if (from === 'row') place.busy(true);
    try {
      await playOrSay(episode.ratingKey);
    } finally {
      if (from === 'row' && !gone) place.busy(false);
      opening = '';
    }
  }
</script>

{#if data}
  {@const show = data.show}
  {@const next = data.next}
  <fp-detail
    title={show.title ?? ''}
    subtitle={secondName(show)}
    facts={facts(show)}
    text={overview(show)}
    image={picture(api, show)}
    backdrop={backdrop(api, show)}
    actions={marks.actions}
    onaction={marks.press}
    back={t('back')}
    onback={nav.back}
  >
    <fp-row gap="s" align="center">
      {#if next}
        <fp-button kind="primary" icon="play" busy={opening === 'next'} onpress={() => play(next, 'next')}>
          {stoppedAt(next) > 0 ? t('play.continue_episode', { code: episodeCode(next) }) : t('play.play_episode', { code: episodeCode(next) })}
        </fp-button>
      {/if}
      {#if !marks.inTitle}
        <TitleMarks {marks} />
      {/if}
    </fp-row>

    {#if data.seasons.length > 1}
      <fp-tabs
        label={t('series.seasons')}
        value={chosen}
        choices={data.seasons.map((s) => ({ value: s.ratingKey, label: s.title ?? '' }))}
        onchange={(e) => pick(e.value)}
      />
    {/if}
    {#if chosen}
      {#if list && !list.length}
        <fp-message title={t('series.empty')} icon="tv" />
      {:else if !list && listFailed === chosen}
        <fp-message kind="error" title={t('error.unreachable_title')} text={t('error.unreachable')}>
          <fp-button icon="refresh" onpress={() => loadEpisodes(chosen!)}>{t('again')}</fp-button>
        </fp-message>
      {:else}
        <fp-list label={t('series.episodes')} busy={!list}>
          {#each list ?? [] as episode (episode.ratingKey)}
            <fp-card {...episodeRow(api, episode)} {...menuOf(episode)} onpress={() => play(episode, 'row')} />
          {/each}
        </fp-list>
      {/if}
    {/if}

    <TitlePeople item={show} {nav} />
    <TitleSimilar {id} {nav} {memo} />
  </fp-detail>
{:else if failed}
  <fp-message kind="error" title={t('error.unreachable_title')} text={t('error.unreachable')}>
    <fp-row gap="s">
      <fp-button icon="refresh" onpress={load}>{t('again')}</fp-button>
      <fp-button kind="quiet" icon="back" onpress={nav.back}>{t('back')}</fp-button>
    </fp-row>
  </fp-message>
{:else}
  <fp-spinner label={t('loading')} />
{/if}
