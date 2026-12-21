// Signing in and out against the pretend plex.tv and server of `fake-plex.ts`: the code, the choice of a server and
// of an address, a token taken back, an address the viewer took back.

import { describe, expect, test } from 'bun:test';
import { isHomeAddress, isHomeName, serverAddress } from '../src/lib/util';
import { AWAY, CODE, fakePlex, HOME, PICTURES, SERVER, SERVER_ID, SERVER_NAME, viewer, watch, type Run, type Surface } from './fake-plex';

const field = (page: Surface) => page.find('input', { kind: 'url' });
const errorOf = (page: Surface) => page.find('text', { tone: 'error' }).text;
const way = (run: Run, key: string, address: string) => run.strings[key].replace('{address}', address);

describe('the code', () => {
  test('is shown with the way to plex.tv/link, and typed there it signs in; the servers are then listed', async () => {
    const fake = fakePlex();
    await watch({ fetch: fake.fetch }, async (run) => {
      const s = run.strings;
      const page = await run.mount();
      expect(page.text).toContain(s['signin.unofficial']);
      expect(fake.requests).toEqual([]);
      await page.press('button', s['signin.submit']);
      expect((await run.until(() => page.find('code'))).props.value).toBe(CODE);
      await page.press('button', s['link.open']);
      expect(run.external).toEqual(['https://plex.tv/link']);
      expect(run.secrets.account).toBeUndefined();

      fake.state.typed = true;
      await run.until(() => page.find('text', SERVER_NAME), { timeout: 6000 });
      expect(run.secrets.account).toBe('account-1');
      expect(run.storage.account).toEqual({ userName: 'Ann' });
      expect(JSON.stringify(run.storage)).not.toContain('account-1');
      // The nearest way first, and nothing that is no server.
      expect(page.all('button').map((b) => b.text).slice(0, 3)).toEqual([way(run, 'signin.at_home', '192.168.1.20:32400'), way(run, 'signin.anywhere', '203.0.113.5:32400'), s['signin.relay']]);
      expect(page.text).not.toContain('Phone');
      // Everything so far was asked of plex.tv, the token in the header.
      expect(new Set(fake.requests.map((r) => r.host))).toEqual(new Set(['plex.tv']));
      expect(fake.requests.some((r) => JSON.stringify(r.query).includes('account-1'))).toBe(false);
    });
  }, 10_000);

  test('taken back, it is not waited for any more', async () => {
    const fake = fakePlex();
    await watch({ fetch: fake.fetch }, async (run) => {
      const page = await run.mount();
      await page.press('button', run.strings['signin.submit']);
      await run.until(() => page.find('code'));
      await page.press('button', run.strings['link.cancel']);
      expect(page.query('code')).toBeNull();
      fake.state.typed = true;
      await Bun.sleep(3300);
      expect(fake.sent('GET', /pins/)).toEqual([]);
      expect(run.secrets.account).toBeUndefined();
    });
  }, 10_000);

  test('plex.tv not answering is said so', async () => {
    const fake = fakePlex();
    fake.fail('network');
    await watch({ fetch: fake.fetch }, async (run) => {
      const page = await run.mount();
      await page.press('button', run.strings['signin.submit']);
      await run.until(() => errorOf(page) === run.strings['error.plextv']);
    });
  });
});

describe('the server', () => {
  test('one chosen from the list is asked of the player, and then shown with the token plex.tv has for it', async () => {
    const fake = fakePlex();
    await watch({ fetch: fake.fetch, ...fake.linked(), origins: [HOME], requestOrigin: () => true }, async (run) => {
      const page = await run.mount();
      await page.press(await run.until(() => page.find('button', way(run, 'signin.at_home', '192.168.1.20:32400'))));
      await run.until(() => page.find('shelf', run.strings['home.continue']));
      expect(run.asked).toEqual([HOME]);
      expect(run.storage.account).toMatchObject({ userName: 'Ann', server: { address: HOME, serverId: SERVER_ID, serverName: SERVER_NAME, local: true } });
      expect(run.secrets.token).toBe('server-1');
      expect(run.storage.asked).toBeUndefined();
      // The server never saw the account's own token, and was told nothing before it said who it is.
      const toServer = fake.requests.filter((r) => r.host !== 'plex.tv');
      expect([toServer[0].path, toServer[0].token]).toEqual(['/identity', '']);
      expect(toServer.some((r) => r.token === 'account-1')).toBe(false);
    });
  });

  test('is gone on to after the player started the plugin again for its address', async () => {
    const fake = fakePlex();
    await watch({ fetch: fake.fetch, ...fake.linked({ asked: { address: AWAY, serverId: SERVER_ID } }), origins: [AWAY], granted: AWAY }, async (run) => {
      const page = await run.mount();
      await run.until(() => page.find('shelf'));
      expect(run.asked).toEqual([]);
      expect((run.storage.account as any).server).toMatchObject({ address: AWAY, local: false });
      expect(run.storage.asked).toBeUndefined();
    });
  });

  test('a name the player does not reach is tried once more in digits', async () => {
    const fake = fakePlex();
    const requestOrigin = (url: string) => {
      if (url === HOME) throw new Error('in words for the log');
      return true;
    };
    await watch({ fetch: fake.fetch, ...fake.linked(), origins: [SERVER], requestOrigin }, async (run) => {
      const page = await run.mount();
      await page.press(await run.until(() => page.find('button', way(run, 'signin.at_home', '192.168.1.20:32400'))));
      await run.until(() => page.find('shelf'));
      expect(run.asked).toEqual([HOME, SERVER]);
    });
  });

  test('an address the viewer does not allow is said so, and no other is asked for', async () => {
    const fake = fakePlex();
    await watch({ fetch: fake.fetch, ...fake.linked(), requestOrigin: () => false }, async (run) => {
      const page = await run.mount();
      await page.press(await run.until(() => page.find('button', way(run, 'signin.at_home', '192.168.1.20:32400'))));
      await run.until(() => errorOf(page) === run.strings['error.not_allowed']);
      expect(run.asked).toEqual([HOME]);
      expect(run.storage.asked).toBeUndefined();
    });
  });

  test('another server at the chosen address gets no token', async () => {
    const fake = fakePlex();
    fake.state.machineIdentifier = 'machine-2';
    await watch({ fetch: fake.fetch, ...fake.linked(), origins: [HOME], requestOrigin: () => true }, async (run) => {
      const page = await run.mount();
      await page.press(await run.until(() => page.find('button', way(run, 'signin.at_home', '192.168.1.20:32400'))));
      await run.until(() => errorOf(page) === run.strings['error.other_server']);
      expect(fake.requests.filter((r) => r.host !== 'plex.tv').every((r) => !r.token)).toBe(true);
      expect(run.secrets.token).toBeUndefined();
    });
  });

  test('one typed is found among the account\'s; one that is not of the account is refused', async () => {
    const fake = fakePlex();
    await watch({ fetch: fake.fetch, ...fake.linked(), origins: [SERVER], requestOrigin: () => true }, async (run) => {
      const page = await run.mount();
      const connect = async (text: string) => {
        await page.type(field(page), text);
        await page.press('button', run.strings['signin.next']);
      };
      await connect('ftp://nowhere');
      await run.until(() => field(page).props.error === run.strings['error.address']);
      expect(run.asked).toEqual([]);
      fake.state.machineIdentifier = 'machine-2';
      await connect('192.168.1.20');
      await run.until(() => field(page).props.error === run.strings['error.not_yours']);
      fake.state.machineIdentifier = '';
      await connect('192.168.1.20');
      await run.until(() => field(page).props.error === run.strings['error.not_plex']);
      fake.state.machineIdentifier = SERVER_ID;
      await connect('192.168.1.20');
      await run.until(() => page.find('shelf'));
      expect(new Set(run.asked)).toEqual(new Set([SERVER]));
    });
  });

  test('the player\'s refusal of a typed name is told by what the name is', async () => {
    const refuse = () => {
      throw new Error('in words for the log');
    };
    const fake = fakePlex();
    await watch({ fetch: fake.fetch, ...fake.linked(), requestOrigin: refuse }, async (run) => {
      const page = await run.mount();
      for (const [typed, key] of [['nas', 'error.digits'], ['nas.example.com', 'error.no_name']]) {
        await page.type(field(page), typed);
        await page.press('button', run.strings['signin.next']);
        await run.until(() => field(page).props.error === run.strings[key]);
      }
    });
  });

  test('an account with no server says so', async () => {
    const fake = fakePlex();
    fake.state.servers = false;
    await watch({ fetch: fake.fetch, ...fake.linked() }, async (run) => {
      const page = await run.mount();
      await run.until(() => page.find('text', run.strings['signin.no_servers']));
    });
  });
});

describe('a sign-in that is over', () => {
  test('a token the server no longer takes is replaced by the one plex.tv has, and the page is drawn', async () => {
    const fake = fakePlex();
    fake.state.serverToken = fake.state.offered = 'server-2';
    await watch(viewer(fake), async (run) => {
      const page = await run.mount();
      await run.until(() => page.find('shelf', run.strings['home.continue']));
      expect(run.secrets.token).toBe('server-2');
      expect(fake.sent('GET', '/api/v2/resources').length).toBe(1);
      // The pictures' token is the new sign-in's too.
      expect(new URL(page.find('card', 'Charade').props.image).searchParams.get('X-Plex-Token')).toBe(PICTURES);
    });
  });

  test('with no other token the viewer is back at the choice of a server, still signed in', async () => {
    const fake = fakePlex();
    fake.state.serverToken = 'server-2';
    await watch(viewer(fake), async (run) => {
      const page = await run.mount();
      await run.until(() => page.find('heading', run.strings['signin.server_title']));
      await run.until(() => run.secrets.token === undefined);
      expect(run.secrets.account).toBe('account-1');
    });
  });

  test('plex.tv out of reach undoes nothing', async () => {
    const fake = fakePlex();
    fake.state.serverToken = 'server-2';
    fake.fail('network', /^\/api\/v2/);
    await watch(viewer(fake), async (run) => {
      const page = await run.mount();
      await run.until(() => page.find('message', { kind: 'error' }));
      expect(run.secrets).toEqual({ account: 'account-1', token: 'server-1' });
    });
  });

  test('an account plex.tv no longer knows is signed out, and told so', async () => {
    const fake = fakePlex();
    fake.state.accountToken = 'account-2';
    await watch({ fetch: fake.fetch, ...fake.linked() }, async (run) => {
      const page = await run.mount();
      await run.until(() => errorOf(page) === run.strings['error.expired']);
      expect(run.secrets).toEqual({});
      expect(run.storage.account).toBeUndefined();
    });
  });

  test('an address taken back in the player is asked for again', async () => {
    const fake = fakePlex();
    await watch({ ...viewer(fake), origins: [], requestOrigin: () => false }, async (run) => {
      const page = await run.mount();
      expect(page.find('message').props.text).toContain(SERVER);
      await page.press('button', run.strings['blocked.allow']);
      expect(run.asked).toEqual([SERVER]);
      expect(fake.requests).toEqual([]);
    });
  });
});

describe('the settings', () => {
  test('name the viewer and the server; "Another server" keeps the account, "Sign out" keeps nothing', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await run.mount({ kind: 'settings' });
      expect(page.text).toContain('Ann');
      expect(page.text).toContain(SERVER_NAME);
      await page.choose('select', '6000000');
      await run.until(() => (run.storage.prefs as any)?.quality === 6_000_000);
      await page.press('button', s['settings.other_server']);
      await run.until(() => page.find('text', s['settings.no_server']));
      expect(run.secrets).toEqual({ account: 'account-1' });
      await page.press('button', s['settings.sign_out']);
      await run.until(() => page.find('text', s['settings.signed_out']));
      expect(run.secrets).toEqual({});
      expect(run.storage.account).toBeUndefined();
      await run.until(() => fake.sent('DELETE', '/api/v2/users/signout')[0]?.token === 'account-1');
    });
  });

  test('every language has the same words', async () => {
    const words = await Promise.all(['en', 'ru', 'zh'].map((l) => Bun.file(`${import.meta.dir}/../locales/${l}.json`).json()));
    const shape = (all: Record<string, string>) => Object.entries(all).map(([key, text]) => [key, (text.match(/\{\w+\}/g) ?? []).sort().join()]).sort();
    expect(shape(words[1])).toEqual(shape(words[0]));
    expect(shape(words[2])).toEqual(shape(words[0]));
  });
});

describe('addresses', () => {
  test('what is typed becomes an address, with Plex\'s port where none is given', () => {
    expect(serverAddress('192.168.1.20')).toBe(SERVER);
    expect(serverAddress('https://media.example.net/plex/')).toBe('https://media.example.net/plex');
    expect(serverAddress('ftp://nowhere')).toBeNull();
  });
  test('home is told from away', () => {
    for (const home of ['http://192.168.1.20:32400', 'http://10.0.0.2', HOME]) expect([home, isHomeAddress(home)]).toEqual([home, true]);
    for (const away of [AWAY, 'https://media.example.net']) expect([away, isHomeAddress(away)]).toEqual([away, false]);
    expect(isHomeName('http://nas:32400')).toBe(true);
    expect(isHomeName(HOME)).toBe(false);
  });
});
