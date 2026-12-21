// plex.tv, as the plugin talks to it: the sign-in by a code, and the servers of the account. Nothing of what is
// watched goes there from the plugin.

import { ServerError, Unauthorized, who } from './api';
import type { Pin, Resource } from './types';

const PLEX_TV = 'https://plex.tv/api/v2';

/** The page where the viewer types the code. */
export const LINK_PAGE = 'https://plex.tv/link';

async function call<T>(method: string, path: string, clientId: string, token?: string): Promise<T> {
  const answer = await fetch(PLEX_TV + path, { method, headers: who(clientId, token) });
  const text = await answer.text();
  if (answer.status === 401) throw new Unauthorized();
  if (!answer.ok) throw new ServerError(answer.status);
  try {
    return JSON.parse(text) as T;
  } catch {
    return null as T;
  }
}

/** A code to type at `LINK_PAGE`: a short one, for a quarter of an hour. */
export const pinStart = (clientId: string) => call<Pin | null>('POST', '/pins', clientId);
/** The same with `authToken` once the code was typed. */
export const pinState = (clientId: string, id: number) => call<Pin | null>('GET', `/pins/${id}`, clientId);
export const user = (clientId: string, token: string) => call<{ title?: string; username?: string } | null>('GET', '/user', clientId, token);
export const signOut = (clientId: string, token: string) => call<null>('DELETE', '/users/signout', clientId, token);

/** The account's servers, its own and the ones shared with it. */
export async function servers(clientId: string, token: string): Promise<Resource[]> {
  const all = await call<Resource[] | null>('GET', '/resources?includeHttps=1&includeRelay=1', clientId, token);
  return (Array.isArray(all) ? all : []).filter((r) => r.clientIdentifier && String(r.provides ?? '').split(',').includes('server'));
}
