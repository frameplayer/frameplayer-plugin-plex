<script lang="ts">
  // Signing in, in two steps: the viewer's Plex account, by a code typed at plex.tv/link, then the server to show,
  // one of the account's at one of its addresses (the player asks the viewer before the plugin may reach it).
  import { app, t } from '@frameplayer/plugin';
  import { untrack } from 'svelte';
  import { LINK_PAGE } from '../plex/plextv';
  import type { Connection, Resource } from '../plex/types';
  import type { PageProps } from '../state/nav.svelte';
  import { plex } from '../state/session.svelte';

  let { place }: { place: PageProps['place'] } = $props();

  /** The address as it stands in the field: what was typed last, before or after the plugin started again. */
  let address = $state(plex.typed);
  let addressError = $state('');
  let error = $state('');
  /** What was pressed and is not answered yet: the code, an address of the list, the address typed. */
  let busy = $state('');
  let asking = $state(false);

  const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));
  // The session says the same reason as the one it throws: it is said once.
  const problem = $derived(error || (plex.problem !== addressError ? plex.problem : ''));
  const waiting = $derived(!!busy || plex.finding);

  $effect(() => place.title(t('section.library')));

  async function during(what: string, work: () => Promise<void>, say: (why: string) => void) {
    error = '';
    addressError = '';
    busy = what;
    try {
      // When the player asks the viewer about an address and they agree, the plugin starts again and this never answers.
      await work();
    } catch (e) {
      say(message(e));
    } finally {
      busy = '';
    }
  }
  const say = (why: string) => (error = why);

  const link = () => during('link', () => plex.startLink(), say);
  // The code stays on the page: a browser that did not open is no reason to stop.
  const openPage = () => app.openExternal(LINK_PAGE).catch(() => {});

  async function loadServers() {
    asking = true;
    error = '';
    try {
      await plex.loadServers();
    } catch (e) {
      error = message(e);
    } finally {
      asking = false;
    }
  }
  $effect(() => {
    if (plex.linked && !plex.servers) untrack(() => void loadServers());
  });

  /** The nearest way first: at home, then from anywhere, then through Plex. */
  const far = (c: Connection): number => (c.relay ? 2 : c.local ? 0 : 1);
  const ways = (server: Resource): Connection[] => [...(server.connections ?? [])].filter((c) => c.uri).sort((a, b) => far(a) - far(b));
  function wayName(c: Connection): string {
    if (c.relay) return t('signin.relay');
    const where = c.address ? (c.port ? `${c.address}:${c.port}` : c.address) : c.uri;
    return t(c.local ? 'signin.at_home' : 'signin.anywhere', { address: where });
  }
  const choose = (server: Resource, c: Connection) => during(c.uri, () => plex.choose(server, c), say);
  const connect = ({ values }: { values: Record<string, string | boolean> }) =>
    during('typed', () => plex.connectTo(String(values.address ?? address)), (why) => (addressError = why));
</script>

<fp-stack narrow>
  {#if plex.link}
    <fp-heading>{t('link.title')}</fp-heading>
    <fp-text tone="muted">{t('link.text')}</fp-text>
    <fp-code value={plex.link.code} label={t('link.code')} />
    <fp-spinner label={t('link.waiting')} />
    <fp-row gap="s">
      <fp-button kind="primary" onpress={openPage}>{t('link.open')}</fp-button>
      <fp-button onpress={() => plex.stopLink()}>{t('link.cancel')}</fp-button>
    </fp-row>
  {:else if !plex.linked}
    <fp-heading>{t('signin.title')}</fp-heading>
    <fp-text tone="muted">{t('signin.text')}</fp-text>
    {#if problem}<fp-text tone="error">{problem}</fp-text>{/if}
    <fp-row>
      <fp-button kind="primary" busy={busy === 'link'} onpress={link}>{t('signin.submit')}</fp-button>
    </fp-row>
    <fp-text tone="muted" size="s">{t('signin.unofficial')}</fp-text>
  {:else}
    <fp-heading>{t('signin.server_title')}</fp-heading>
    <fp-text tone="muted">{t('signin.server_text')}</fp-text>
    {#if problem}<fp-text tone="error">{problem}</fp-text>{/if}
    {#if plex.servers}
      {#each plex.servers as server (server.clientIdentifier)}
        <fp-stack gap="s">
          <fp-text strong>{server.name || server.clientIdentifier}</fp-text>
          {#each ways(server) as way (way.uri)}
            <fp-row>
              <fp-button busy={busy === way.uri} disabled={waiting && busy !== way.uri} onpress={() => choose(server, way)}>{wayName(way)}</fp-button>
            </fp-row>
          {:else}
            <fp-text tone="muted">{t('signin.no_ways')}</fp-text>
          {/each}
        </fp-stack>
      {:else}
        <fp-text>{t('signin.no_servers')}</fp-text>
      {/each}
    {:else if asking}
      <fp-spinner label={t('loading')} />
    {/if}
    <fp-divider />
    <fp-form label={t('signin.typed')} busy={busy === 'typed' || plex.finding} onsubmit={connect}>
      <fp-input
        name="address"
        label={t('signin.typed')}
        kind="url"
        placeholder={t('signin.address_placeholder')}
        hint={t('signin.address_hint')}
        error={addressError || undefined}
        value={address}
        oninput={(e) => (address = e.value)}
      />
      <fp-row gap="s">
        <fp-button submit busy={busy === 'typed' || plex.finding}>{t('signin.next')}</fp-button>
        <fp-button kind="quiet" icon="refresh" busy={asking} disabled={waiting} onpress={loadServers}>{t('signin.again')}</fp-button>
        <fp-button kind="quiet" disabled={waiting} onpress={() => plex.signOut()}>{t('settings.sign_out')}</fp-button>
      </fp-row>
    </fp-form>
  {/if}
</fp-stack>
