<script lang="ts">
  // The section: the server's first page under two tabs, and the pages gone to from it. The same component is
  // the search (`"search": true`): the player has the field, and gives the words as `query`.
  import { t, view, type ViewProps } from '@frameplayer/plugin';
  import Blocked from '../pages/Blocked.svelte';
  import Found from '../pages/Found.svelte';
  import Home from '../pages/Home.svelte';
  import ItemPage from '../pages/ItemPage.svelte';
  import LibraryPage from '../pages/LibraryPage.svelte';
  import ListPage from '../pages/ListPage.svelte';
  import PersonPage from '../pages/PersonPage.svelte';
  import Playlists from '../pages/Playlists.svelte';
  import SignIn from '../pages/SignIn.svelte';
  import { Nav, type Memo } from '../state/nav.svelte';
  import { prefs } from '../state/prefs.svelte';
  import { plex } from '../state/session.svelte';

  let { query = '' }: ViewProps = $props();

  const place = view();
  const nav = new Nav();
  const top = $derived(nav.top);

  // The libraries are the home page's first shelf, no tab of their own.
  const TABS = ['home', 'playlists'] as const;
  const tab = $derived((TABS as readonly string[]).includes(prefs.tab) ? prefs.tab : 'home');
  /** A tab's own keep, as a page's. */
  const keep = (name: string): Memo => (nav.root[name] ??= {});

  // Another server, another user or other words: back to the start, nothing of the last one shown.
  $effect.pre(() => {
    void plex.account?.server?.serverId;
    void plex.account?.userName;
    void plex.signedIn;
    void query;
    nav.reset();
  });
</script>

{#if !plex.ready}
  <fp-spinner label={t('loading')} />
{:else if !plex.signedIn}
  <SignIn {place} />
{:else if !plex.allowed}
  <Blocked {place} />
{:else if top}
  {#key top}
    {#if top.page.kind === 'library'}
      <LibraryPage {place} {nav} memo={top.memo} page={top.page} />
    {:else if top.page.kind === 'person'}
      <PersonPage {place} {nav} memo={top.memo} page={top.page} />
    {:else if top.page.kind === 'collections' || top.page.kind === 'playlist'}
      <ListPage {place} {nav} memo={top.memo} page={top.page} />
    {:else}
      <ItemPage {place} {nav} memo={top.memo} id={top.page.id} seen={top.page.seen} />
    {/if}
  {/key}
{:else if query}
  {#key query}
    <Found {place} {nav} memo={keep('found')} {query} />
  {/key}
{:else}
  <fp-tabs
    label={t('manifest.name')}
    value={tab}
    choices={[
      { value: 'home', label: t('tab.home') },
      { value: 'playlists', label: t('tab.playlists') },
    ]}
    onchange={(e) => prefs.setTab(e.value)}
  />
  {#if tab === 'playlists'}
    <Playlists {place} {nav} memo={keep('playlists')} />
  {:else}
    <Home {place} {nav} memo={keep('home')} />
  {/if}
{/if}
