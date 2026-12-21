// The viewer's Plex account and the server of it the plugin shows. One instance for every surface of the plugin (its
// section, its search, its settings), which run in one isolate.
//
// Signing in is Plex's own way: a code typed at plex.tv/link. plex.tv then names the account's servers, each with the
// addresses it is reached at and a token of its own. The player lets the plugin reach an address only once the viewer
// allows it (`requestOrigin`); when they agree the plugin starts again, so the server is kept in the store before the
// question, and the new start goes on from it (`load`).

import { app, log, requestOrigin, secrets, storage, t } from '@frameplayer/plugin';
import { connect, Unauthorized, Unreachable, type Api } from '../plex/api';
import * as plextv from '../plex/plextv';
import type { Connection, Resource } from '../plex/types';
import { isHomeAddress, isHomeName, newId, originOf, serverAddress } from '../lib/util';

/** The server the viewer chose. Kept in `storage`, as the account is; the tokens are in `secrets`. */
export interface Server {
  address: string;
  serverId: string;
  serverName: string;
  /** The server's version, "1.43.6.11212". */
  version?: string;
  local: boolean;
}

export interface Account {
  userName: string;
  server?: Server;
}

/** A server asked about, and what the viewer chose it as: kept over the plugin's new start. */
interface Asked {
  address: string;
  /** Which server has to answer there; none for an address typed. */
  serverId?: string;
}

/** How often plex.tv is asked whether the code was typed. */
const LINK_EVERY_MS = 3000;
/** A transient token lives two days at most: another is asked for well before. */
const PICTURES_MS = 12 * 60 * 60 * 1000;

const allowedNow = (address: string | undefined): boolean => !!address && app.origins.some((o) => originOf(o) === originOf(address));

/**
 * The address a server is reached at now: itself when its origin is allowed, else the one the player has just granted
 * in its place (`app.granted`), with the typed path kept (`/plex`); null when neither.
 */
function reachedAs(address: string): string | null {
  if (allowedNow(address)) return address;
  if (!app.granted) return null;
  return originOf(app.granted) + new URL(address).pathname.replace(/\/+$/, '');
}

const said = (e: unknown): string => String((e as Error)?.message ?? e);

class Session {
  account = $state.raw<Account | null>(null);
  /** The token of the chosen server. */
  token = $state('');
  /** What is kept was read: until then nothing is known, and a page shows a spinner. */
  ready = $state(false);
  /** A server is being asked who it is. */
  finding = $state(false);
  /** A sign-in under way: the code to type at plex.tv/link. */
  link = $state.raw<{ code: string } | null>(null);
  /** The account's servers, once plex.tv has named them. */
  servers = $state.raw<Resource[] | null>(null);
  /** Why the viewer is not signed in though they were, or why their server could not be used: in their words. */
  problem = $state('');
  /** The address typed last, to fill the field with after the plugin started again. */
  typed = $state('');
  /** Moves on when what the server knows of the viewer changed (a film ended, a mark was set): pages that show it ask again. */
  revision = $state(0);

  /** The token of the account on plex.tv: for the list of servers and nothing else. */
  #accountToken = $state('');
  #clientId = $state('');
  #pictures = $state('');

  /** The server, to ask. Null before one is chosen. */
  api: Api | null = $derived.by(() => {
    const server = this.account?.server;
    return server ? connect({ address: server.address, clientId: this.#clientId, local: server.local }, this.token || null, this.#pictures) : null;
  });
  /** An account, with a server chosen or not. */
  linked = $derived(!!(this.account && this.#accountToken));
  signedIn = $derived(!!(this.linked && this.account?.server && this.token));
  /** Whether the player still lets the plugin reach the server: the viewer can take the address back in the settings. */
  allowed = $derived(allowedNow(this.account?.server?.address));

  /** Moves on with every change of server or user: an answer for an earlier one is nobody's. */
  #epoch = 0;
  #linkTimer: ReturnType<typeof setInterval> | undefined;
  /** The question for the pictures' token, and when it was asked. */
  #picturesAsked: { at: number; epoch: number; done: Promise<void> } | null = null;

  /** Reads what is kept. Short: the first screen waits for it, so nobody is asked anything in it. */
  async load(): Promise<void> {
    const secret = (key: string) => secrets.get(key).catch(() => undefined);
    const [account, clientId, asked, accountToken, token] = await Promise.all([
      storage.get('account'), storage.get('clientId'), storage.get('asked') as Promise<Asked | undefined>, secret('account'), secret('token'),
    ]);
    this.#clientId = typeof clientId === 'string' ? clientId : '';
    if (account && accountToken && this.#clientId) {
      this.account = account;
      this.#accountToken = accountToken;
      this.token = account.server ? (token ?? '') : '';
    }
    // A server asked about before the plugin started again: allowed now, so it is found.
    if (asked?.address) {
      if (!asked.serverId) this.typed = asked.address;
      const reached = this.linked ? reachedAs(asked.address) : null;
      // Nobody waits for this one: why it failed is said on the page of the servers.
      if (reached) void this.#find(reached, asked.serverId).catch((e) => (this.problem = said(e)));
      else await storage.remove('asked');
    }
    this.ready = true;
  }

  async #client(): Promise<string> {
    if (!this.#clientId) {
      this.#clientId = newId();
      await storage.set('clientId', this.#clientId);
    }
    return this.#clientId;
  }

  // ---- The account ----

  /** Asks plex.tv for a code, and waits until the viewer types it there: `link.code` is shown meanwhile. */
  async startLink(): Promise<void> {
    this.problem = '';
    const clientId = await this.#client();
    let pin;
    try {
      pin = await plextv.pinStart(clientId);
    } catch (e) {
      log.warn('pin:', said(e));
    }
    if (!pin?.id || !pin.code) throw new Error(t('error.plextv'));
    const id = pin.id;
    this.stopLink();
    const mine = ++this.#epoch;
    const until = Date.now() + (pin.expiresIn ?? 900) * 1000;
    this.link = { code: pin.code };
    let asking = false;
    this.#linkTimer = setInterval(async () => {
      if (mine !== this.#epoch) return;
      if (Date.now() > until) {
        this.stopLink();
        this.problem = t('error.code_expired');
        return;
      }
      if (asking) return;
      asking = true;
      try {
        const token = (await plextv.pinState(clientId, id))?.authToken;
        if (!token || mine !== this.#epoch) return;
        this.stopLink();
        await this.#linkedWith(clientId, token, mine);
      } catch (e) {
        // plex.tv did not answer this time: the next one may be answered.
        log.warn('pin:', said(e));
      } finally {
        asking = false;
      }
    }, LINK_EVERY_MS);
  }

  async #linkedWith(clientId: string, token: string, mine: number): Promise<void> {
    // The name is only shown: a sign-in without it is a sign-in.
    const user = await plextv.user(clientId, token).catch(() => null);
    if (mine !== this.#epoch) return;
    this.account = { userName: user?.title || user?.username || '' };
    this.#accountToken = token;
    this.token = '';
    this.servers = null;
    this.problem = '';
    await Promise.all([secrets.set('account', token), secrets.remove('token'), storage.set('account', this.account)]);
  }

  stopLink(): void {
    if (this.#linkTimer) clearInterval(this.#linkTimer);
    this.#linkTimer = undefined;
    this.link = null;
  }

  // ---- The server ----

  /** Asks plex.tv for the account's servers. An account it no longer knows is signed out, and says so. */
  async #askServers(): Promise<Resource[]> {
    const mine = this.#epoch;
    try {
      return await plextv.servers(this.#clientId, this.#accountToken);
    } catch (e) {
      log.warn('servers:', said(e));
      if (e instanceof Unauthorized) {
        if (mine === this.#epoch) {
          await this.signOut({ tellPlex: false });
          this.problem = t('error.expired');
        }
        throw new Error(t('error.expired'));
      }
      throw new Error(t('error.plextv'));
    }
  }

  /** The servers to choose from. Throws the reason in the viewer's words. */
  async loadServers(): Promise<void> {
    const mine = this.#epoch;
    const found = await this.#askServers();
    if (mine === this.#epoch) this.servers = found;
  }

  /**
   * Asks the server who it is, and keeps it with the token plex.tv has for it. It is told nothing of the viewer
   * before it said it is the one of their account. Throws the reason in the viewer's words.
   */
  async #find(address: string, serverId?: string): Promise<void> {
    this.finding = true;
    this.problem = '';
    const mine = this.#epoch;
    try {
      let identity;
      try {
        identity = await connect({ address, clientId: this.#clientId }, null).identity();
      } catch (e) {
        // `asked` stays: a server that was off, or whose certificate the viewer is yet to accept, is tried at the next start.
        log.warn('identity:', said(e));
        throw new Error(t('error.unreachable'));
      }
      const id = identity.machineIdentifier;
      if (!id || (serverId && id !== serverId)) {
        await storage.remove('asked');
        throw new Error(t(id ? 'error.other_server' : 'error.not_plex'));
      }
      const server = (await this.#askServers()).find((r) => r.clientIdentifier === id);
      if (mine !== this.#epoch) return;
      await storage.remove('asked');
      if (!server?.accessToken) throw new Error(t('error.not_yours'));
      this.#epoch++;
      this.#pictures = '';
      this.token = server.accessToken;
      this.account = {
        userName: this.account?.userName ?? '',
        server: { address, serverId: id, serverName: server.name || '', version: identity.version, local: isHomeAddress(address) },
      };
      await Promise.all([secrets.set('token', server.accessToken), storage.set('account', this.account)]);
    } finally {
      this.finding = false;
    }
  }

  /** Asks the viewer to allow the address, and goes on when it was allowed already: a yes starts the plugin again. Throws what the player threw. */
  async #ask(asked: Asked): Promise<void> {
    await storage.set('asked', asked);
    let yes: boolean;
    try {
      yes = await requestOrigin(asked.address);
    } catch (e) {
      await storage.remove('asked');
      log.warn('address:', said(e));
      throw e;
    }
    if (!yes) {
      await storage.remove('asked');
      throw new Error(t('error.not_allowed'));
    }
    await this.#find(reachedAs(asked.address) ?? asked.address, asked.serverId);
  }

  /** One of the account's servers, at one of its addresses. Throws the reason in the viewer's words. */
  async choose(server: Resource, connection: Connection): Promise<void> {
    this.problem = '';
    const serverId = server.clientIdentifier;
    // The name plex.tv has for a server at home (`192-168-1-20.….plex.direct`) carries its certificate, and some
    // routers do not answer for a name that leads into the network: its digits are the other way there.
    const digits = connection.local && !server.httpsRequired && connection.address && connection.port ? serverAddress(`http://${connection.address.includes(':') ? `[${connection.address}]` : connection.address}:${connection.port}`) : null;
    const ways = [connection.uri.replace(/\/+$/, ''), ...(digits && digits !== connection.uri ? [digits] : [])];
    for (const [i, address] of ways.entries()) {
      let refused = false;
      try {
        await this.#ask({ address, serverId }).catch((e) => {
          // The player refused the address before it asked anybody: nothing was allowed or denied yet.
          refused = !allowedNow(address) && said(e) !== t('error.not_allowed');
          throw e;
        });
        return;
      } catch (e) {
        if (!refused) throw e;
        if (i === ways.length - 1) throw new Error(t('error.no_name'));
      }
    }
  }

  /** A server at an address typed. Throws the reason in the viewer's words. */
  async connectTo(typed: string): Promise<void> {
    const address = serverAddress(typed);
    if (!address) throw new Error(t('error.address'));
    this.problem = '';
    this.typed = address;
    try {
      await this.#ask({ address });
    } catch (e) {
      // The player refuses before it asks the viewer, and says why in words meant for the log alone. Which refusal it
      // was is told by the address: a name of the home network, or any other name nothing answers for.
      if (allowedNow(address) || said(e) === t('error.not_allowed')) throw e;
      throw new Error(t(isHomeName(address) ? 'error.digits' : 'error.no_name'));
    }
  }

  /** Back to the choice of a server; the account stays. */
  async leaveServer(): Promise<void> {
    this.#epoch++;
    this.token = '';
    this.#pictures = '';
    this.servers = null;
    this.problem = '';
    if (this.account) this.account = { userName: this.account.userName };
    await Promise.all([storage.set('account', this.account ?? undefined), storage.remove('asked'), secrets.remove('token').catch(() => {})]);
  }

  /** The viewer took the address back, and gives it again: a yes starts the plugin again and this never answers; `false` is their no. */
  async allowAgain(): Promise<boolean> {
    return this.account?.server ? requestOrigin(this.account.server.address) : false;
  }

  /** Signed out, by the viewer or by plex.tv: nothing of the account stays. */
  async signOut({ tellPlex = true } = {}): Promise<void> {
    this.stopLink();
    const token = this.#accountToken;
    this.#epoch++;
    this.account = null;
    this.#accountToken = '';
    this.token = '';
    this.#pictures = '';
    this.servers = null;
    this.problem = '';
    await Promise.all([
      storage.remove('account'), storage.remove('asked'), secrets.remove('account').catch(() => {}), secrets.remove('token').catch(() => {}),
    ]);
    // Takes this device out of the account: the tokens are worth nothing after it.
    if (tellPlex && token) await plextv.signOut(this.#clientId, token).catch((e) => log.warn('sign out:', said(e)));
  }

  // ---- Asking the server ----

  /** The pictures' transient token: asked for before the first question, and again when it is old. Without it the pages have no pictures, and everything else. */
  #picturesReady(api: Api): Promise<void> {
    const epoch = this.#epoch;
    const asked = this.#picturesAsked;
    if (asked && asked.epoch === epoch && Date.now() - asked.at < PICTURES_MS) return asked.done;
    const done = api.pictureToken().then(
      (token) => {
        if (epoch === this.#epoch) this.#pictures = token;
      },
      (e) => log.warn('pictures:', said(e)),
    );
    this.#picturesAsked = { at: Date.now(), epoch, done };
    return done;
  }

  /** Another token of the server from plex.tv, when the one kept is no longer good; `false` when it has no other. */
  async #renew(): Promise<boolean> {
    const mine = this.#epoch;
    const id = this.account?.server?.serverId;
    const fresh = (await this.#askServers()).find((r) => r.clientIdentifier === id)?.accessToken;
    if (mine !== this.#epoch) return false;
    if (!fresh || fresh === this.token) return false;
    this.token = fresh;
    this.#picturesAsked = null;
    await secrets.set('token', fresh);
    return true;
  }
  #renewing: Promise<boolean> | null = null;

  /**
   * A question to the server. One it refuses for the token is asked once more with a new one from plex.tv; when there
   * is none, the viewer is back at the choice of a server, which says why. Everything else is thrown on as it came.
   */
  async ask<T>(work: (api: Api) => Promise<T>): Promise<T> {
    const first = this.api;
    if (!first || !this.signedIn) throw new Unauthorized();
    const [mine, token] = [this.#epoch, this.token];
    await this.#picturesReady(first);
    if (mine !== this.#epoch) throw new Unauthorized();
    try {
      return await work(this.api!);
    } catch (e) {
      // It may be starting again, which forgets the pictures' token: another is asked for with the next question.
      if (e instanceof Unreachable) this.#picturesAsked = null;
      if (!(e instanceof Unauthorized) || mine !== this.#epoch) throw e;
      if (token === this.token) {
        this.#renewing ??= this.#renew().finally(() => (this.#renewing = null));
        // plex.tv did not answer: nothing is known of the sign-in, so nothing of it is undone.
        const renewed = await this.#renewing.catch(() => null);
        if (renewed === null || mine !== this.#epoch) throw renewed === null && this.linked ? new Error('the token could not be renewed') : e;
        if (!renewed) {
          await this.leaveServer();
          this.problem = t('error.server_expired');
          throw e;
        }
      }
      await this.#picturesReady(this.api!);
      if (mine !== this.#epoch) throw e;
      return work(this.api!);
    }
  }

  /** What the server knows of the viewer changed: pages that show it ask again. */
  touch(): void {
    this.revision++;
  }
}

export const plex = new Session();
