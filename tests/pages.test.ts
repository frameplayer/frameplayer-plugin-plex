// Browsing the pretend server of `fake-plex.ts`: the home shelves, a library's grid with its order and filters, the
// playlists, a collection, a show, a title, a person, the search.

import { describe, expect, test } from 'bun:test';
import { cardsIn, fakePlex, ID, PICTURES, SERVER, SERVER_NAME, titles, viewer, watch, type Run } from './fake-plex';

const latest = (run: Run, name: string) => run.strings['home.latest'].replace('{name}', name);
const lists = (fake: ReturnType<typeof fakePlex>) => fake.sent('GET', `/library/sections/${ID.movies}/all`);

async function library(run: Run, name: string) {
  const page = await run.mount();
  await page.press(await run.until(() => cardsIn(page.find('shelf', run.strings['tab.libraries'])).find((c) => c.props.title === name)));
  await run.until(() => cardsIn(page.find('grid', name)).length);
  return page;
}

describe('the first page', () => {
  test('has what is under way and next, the libraries of video, and the newest of each', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await run.mount();
      await run.until(() => page.find('shelf', latest(run, 'Shows')));
      expect(page.all('shelf').map((x) => x.props.title)).toEqual([s['home.continue'], s['tab.libraries'], latest(run, 'Films'), latest(run, 'Shows')]);
      expect(page.title).toBe(SERVER_NAME);
      const [friday, next] = cardsIn(page.find('shelf', s['home.continue']));
      expect(friday.props).toMatchObject({ id: ID.friday, title: 'His Girl Friday', subtitle: '1940' });
      expect(friday.props.progress).toBeCloseTo(600 / 5520, 5);
      expect(next.props).toMatchObject({ id: ID.s1e2, title: 'The Beverly Hillbillies', subtitle: 'S1 E2 · Getting Settled' });
      expect(titles(page.find('shelf', s['tab.libraries']))).toEqual(['Films', 'Shows']);
      expect(titles(page.find('shelf', latest(run, 'Films'))).slice(0, 3)).toEqual(['The Gold Rush', 'His Girl Friday', 'The General']);
    });
  });

  test('a picture\'s address carries the transient token, and no address the viewer\'s own', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      const page = await run.mount();
      const card = await run.until(() => page.find('card', 'Charade'));
      const at = new URL(card.props.image);
      expect(at.origin + at.pathname).toBe(`${SERVER}/photo/:/transcode`);
      expect(at.searchParams.get('X-Plex-Token')).toBe(PICTURES);
      // A library's own picture is asked for whether the server names it in its list or not.
      const tile = (name: string) => new URL(page.find('card', name).props.image).searchParams;
      expect(tile('Films').get('url')).toBe('/library/sections/1/composite/296?width=640&height=360');
      expect(tile('Films').get('X-Plex-Token')).toBe(PICTURES);
      expect(tile('Shows').get('url')).toBe('/library/sections/2/composite/1');
      expect(page.text).not.toContain('server-1');
      for (const r of fake.requests) expect(JSON.stringify(r.query)).not.toMatch(/server-1|account-1/);
      expect(fake.requests.every((r) => r.token === 'server-1')).toBe(true);
    });
  });

  test('without a token for the pictures everything else is there', async () => {
    const fake = fakePlex();
    fake.state.pictures = false;
    await watch(viewer(fake), async (run) => {
      const page = await run.mount();
      await run.until(() => page.find('card', 'Charade'));
    });
  });

  test('a film under way plays from the button on its card, from where it was left', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      const page = await run.mount();
      await page.fire(await run.until(() => page.find('card', 'His Girl Friday')), 'play');
      const film = await run.until(() => run.opened[0]);
      expect(film).toMatchObject({ key: ID.friday, resume: { position: 600, updatedAt: 1_700_000_000_000 } });
    });
  });

  test('a server that does not answer is said so, and "Try again" asks again', async () => {
    const fake = fakePlex();
    fake.fail('network');
    await watch(viewer(fake), async (run) => {
      const page = await run.mount();
      await run.until(() => page.find('message', { kind: 'error' }));
      fake.mend();
      await page.press('button', run.strings.again);
      await run.until(() => page.find('shelf', run.strings['home.continue']));
      expect(run.secrets.token).toBe('server-1');
    });
  });
});

describe('a library', () => {
  test('is sorted and filtered as asked, and keeps it', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await library(run, 'Films');
      const shown = () => titles(page.find('grid', 'Films'));
      expect(shown()).toEqual(['Charade', 'The General', 'The Gold Rush', 'His Girl Friday', 'Napoleon']);
      await page.choose(page.find('select', s['library.sort']), 'addedAt');
      await run.until(() => shown()[0] === 'The Gold Rush');
      expect(lists(fake).at(-1)!.query.sort).toBe('addedAt:desc,titleSort');
      await page.toggle(page.find('switch', s['library.unwatched']), true);
      await run.until(() => shown().length === 4);
      await page.choose(page.find('select', s['library.genre']), '5');
      await run.until(() => shown().length === 2);
      expect(lists(fake).at(-1)!.query).toMatchObject({ genre: '5', unwatched: '1', type: '1' });
      expect((run.storage.prefs as any).views[ID.movies]).toEqual({ sortBy: 'addedAt', descending: true, unwatched: true, genre: '5' });
    });
  });

  test('is read a page at a time, and is as it was on the way back', async () => {
    const fake = fakePlex();
    for (let i = 0; i < 70; i++) fake.items[`9${i}`] = { ratingKey: `9${i}`, type: 'movie', title: `Reel ${i}`, titleSort: `Z${100 + i}`, addedAt: 1 };
    await watch(viewer(fake), async (run) => {
      const page = await library(run, 'Films');
      const grid = () => page.find('grid', 'Films');
      expect(cardsIn(grid()).length).toBe(60);
      await page.fire(grid(), 'end');
      await run.until(() => cardsIn(grid()).length === 75);
      expect(lists(fake).at(-1)!.query['X-Plex-Container-Start']).toBe('60');
      const asked = lists(fake).length;
      await page.press(cardsIn(grid())[0]);
      await run.until(() => page.find('detail', 'Charade').props.facts);
      await page.fire('detail', 'back');
      expect(cardsIn(grid()).length).toBe(75);
      expect(lists(fake).length).toBe(asked);
    });
  });

  test('has its collections behind a button, and a collection its titles', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      const page = await library(run, 'Films');
      await page.press('button', run.strings['library.collections']);
      await page.press(await run.until(() => page.find('card', 'Silent Classics')));
      await run.until(() => page.find('card', 'The General'));
      expect(page.find('detail').props).toMatchObject({ title: 'Silent Classics', text: 'Without a word.' });
      expect(titles(page.find('grid', run.strings['collection.titles']))).toEqual(['The General', 'The Gold Rush']);
    });
  });
});

test('the playlists are the second tab, and a title that stands twice in one is drawn once', async () => {
  const fake = fakePlex();
  await watch(viewer(fake), async (run) => {
    const page = await run.mount();
    await page.choose('tabs', 'playlists');
    await page.press(await run.until(() => page.find('card', 'Weekend')));
    await run.until(() => page.find('card', 'Charade'));
    expect(cardsIn(page.find('grid', 'Weekend')).map((c) => c.props.id)).toEqual([ID.charade, ID.s1e2]);
  });
});

test('a search finds titles and people, once each, and a person has what they are in', async () => {
  const fake = fakePlex();
  await watch(viewer(fake), async (run) => {
    const s = run.strings;
    const page = await run.mount({ kind: 'search', query: 'keaton' });
    const people = await run.until(() => page.find('shelf', s['search.people']));
    expect(titles(people)).toEqual(['Buster Keaton']);
    await page.press(cardsIn(people)[0]);
    await run.until(() => page.find('card', 'The General'));
    expect(page.find('detail').props.title).toBe('Buster Keaton');
    expect(fake.sent('GET', `/library/people/${ID.keaton}/media`).length).toBe(1);
  });
  await watch(viewer(fake), async (run) => {
    const page = await run.mount({ kind: 'search', query: 'nothing like it' });
    await run.until(() => page.find('message', run.strings['search.empty_title']));
  });
});

describe('a title', () => {
  const open = async (run: Run, title: string) => {
    const page = await run.mount({ kind: 'search', query: title });
    await page.press(await run.until(() => page.find('card', title)));
    await run.until(() => page.find('detail', title).props.facts);
    return page;
  };

  test('has its facts, its people and what is like it', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      const page = await open(run, 'Charade');
      const facts = page.find('detail').props.facts.map((f: any) => f.text ?? f);
      for (const fact of ['1963', '1 h 40 min', 'NR']) expect(facts).toContain(fact);
      expect(facts.join(' ')).toContain('94%');
      expect(titles(page.find('shelf', run.strings['title.cast']))).toContain('Audrey Hepburn');
      await run.until(() => page.find('shelf', run.strings['title.similar']));
    });
  });

  test('plays with the soundtrack and the subtitles chosen on its page, which the server keeps', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await open(run, 'Charade');
      await page.choose(page.find('select', s['pick.audio']), '102');
      await page.choose(page.find('select', s['pick.subtitles']), '104');
      await page.press(page.find('button', s['play.play']));
      const film = await run.until(() => run.opened[0]);
      expect(film).toMatchObject({ audio: 2, subtitle: 2 });
      expect(fake.sent('PUT', '/library/parts/1110')[0].query).toEqual({ audioStreamID: '102', subtitleStreamID: '104' });
    });
  });

  test('is marked watched and not, on the server', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      const page = await open(run, 'Charade');
      const detail = () => page.find('detail', 'Charade');
      const mark = () => detail().props.actions?.[0];
      if (mark()) await page.action(detail(), mark().id);
      else await page.press('button', run.strings['mark.watched_short']);
      await run.until(() => fake.items[ID.charade].viewCount === 1);
      expect(fake.sent('PUT', '/:/scrobble')[0].query).toEqual({ identifier: 'com.plexapp.plugins.library', key: ID.charade });
    });
  });

  test('under way, it starts over from a button with an arrow going round, not the one of a previous film', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      const page = await open(run, 'His Girl Friday');
      const over = page.find('button', { label: run.strings['play.restart'] });
      expect(over.props.size).toBe('l');
      expect(over.props.glyph.map((shape: { d: string }) => shape.d.slice(0, 7))).toEqual(['M12 4.4', 'M12.6 2']);
      await page.press(over);
      expect((await run.until(() => run.opened[0])).startAt).toBe(0);
    });
  });

  test('a version chosen is the one played', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      const page = await open(run, 'The General');
      await page.choose(page.find('select', run.strings['pick.version']), '122');
      await page.press(page.find('button', run.strings['play.play']));
      const film = await run.until(() => run.opened[0]);
      expect(film.url).toBe(`${SERVER}/library/parts/1220/1/file.mkv`);
      expect(film.variant).toBe('122');
    });
  });
});

test('a show plays its next episode, and shows its seasons', async () => {
  const fake = fakePlex();
  await watch(viewer(fake), async (run) => {
    const s = run.strings;
    const page = await run.mount({ kind: 'search', query: 'Hillbillies' });
    await page.press(await run.until(() => page.find('card', { id: ID.show })));
    const rows = await run.until(() => cardsIn(page.find('list', s['series.episodes'])).length && page.find('list', s['series.episodes']));
    expect(cardsIn(rows).map((c) => c.props.id)).toEqual([ID.s1e1, ID.s1e2]);
    expect(cardsIn(rows)[0].props.watched).toBe(true);
    await page.press('button', s['play.play_episode'].replace('{code}', 'S1 E2'));
    const film = await run.until(() => run.opened[0]);
    expect(film.key).toBe(ID.s1e2);
    // The queue is the whole show without its specials.
    expect(film.episodes?.map((e) => e.key)).toEqual([ID.s1e1, ID.s1e2, ID.s2e1]);
  });
});

describe("a card's menu", () => {
  const ids = (card: any) => (card.props.menu ?? []).map((row: any) => row.id);
  const goingOn = (page: any, run: Run) => cardsIn(page.find('shelf', run.strings['home.continue'])).map((c) => c.props.id);

  test('has the marks that apply, and the way to the title in Plex Web', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      const page = await library(run, 'Films');
      const card = (title: string) => page.find('card', title);
      expect(card('Charade').props.menu).toEqual([
        { id: 'watched', icon: 'check', label: run.strings['mark.watched'] },
        { id: 'web', icon: 'external', label: run.strings['menu.web'] },
      ]);
      expect(ids(card('The Gold Rush'))).toEqual(['unwatched', 'web']);
      // Stopped in the middle: it can be ended, and forgotten.
      expect(ids(card('His Girl Friday'))).toEqual(['watched', 'unwatched', 'web']);
      // A show with one episode seen, too.
      expect(ids(cardsIn((await library(run, 'Shows')).find('grid', 'Shows'))[0])).toEqual(['watched', 'unwatched', 'web']);
    });
  });

  test('is on titles alone: not on a library, a person, a collection or a playlist', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      const page = await run.mount();
      await run.until(() => page.find('shelf', latest(run, 'Shows')));
      expect(cardsIn(page.find('shelf', run.strings['tab.libraries'])).flatMap(ids)).toEqual([]);
      const films = await library(run, 'Films');
      await films.press('button', run.strings['library.collections']);
      expect(ids(await run.until(() => films.find('card', 'Silent Classics')))).toEqual([]);
      const found = await run.mount({ kind: 'search', query: 'keaton' });
      expect(cardsIn(await run.until(() => found.find('shelf', run.strings['search.people']))).flatMap(ids)).toEqual([]);
      await page.choose('tabs', 'playlists');
      expect(ids(await run.until(() => page.find('card', 'Weekend')))).toEqual([]);
    });
  });

  test('opens the title in Plex Web by an address without a token or the server\'s own', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      const page = await library(run, 'Films');
      await page.menu(page.find('card', 'Charade'), 'web');
      expect(run.external).toEqual([`https://app.plex.tv/desktop/#!/server/machine-1/details?key=%2Flibrary%2Fmetadata%2F${ID.charade}`]);
      expect(run.external[0]).not.toMatch(/token|server-1|account-1|transient|192\.168/i);
      expect(run.toasts).toEqual([]);
    });
  });

  test('a page the player did not open is said so', async () => {
    const fake = fakePlex();
    await watch({ ...viewer(fake), openExternal: () => { throw new Error('no more than 3 pages a minute'); } }, async (run) => {
      const page = await library(run, 'Films');
      await page.menu(page.find('card', 'Charade'), 'web');
      await run.until(() => run.toasts.includes(run.strings['error.page']));
    });
  });

  test('on the first page, "unwatched" takes a film out of what goes on, and "watched" brings the next episode', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      const page = await run.mount();
      await run.until(() => page.find('shelf', run.strings['home.continue']));
      expect(goingOn(page, run)).toEqual([ID.friday, ID.s1e2]);
      const card = (id: string) => cardsIn(page.find('shelf', run.strings['home.continue'])).find((c) => c.props.id === id)!;
      await page.menu(card(ID.friday), 'unwatched');
      await run.until(() => goingOn(page, run).join() === ID.s1e2);
      expect(fake.sent('PUT', '/:/unscrobble').map((r) => r.query.key)).toEqual([ID.friday]);
      await page.menu(card(ID.s1e2), 'watched');
      await run.until(() => goingOn(page, run).join() === ID.s2e1);
    });
  });

  test('in a search the card is drawn with its mark', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      const page = await run.mount({ kind: 'search', query: 'Charade' });
      await page.menu(await run.until(() => page.find('card', 'Charade')), 'watched');
      await run.until(() => page.find('card', 'Charade').props.watched === true);
      expect(ids(page.find('card', 'Charade'))).toEqual(['unwatched', 'web']);
    });
  });

  test('among the titles alike too', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      const page = await run.mount({ kind: 'search', query: 'Charade' });
      await page.press(await run.until(() => page.find('card', 'Charade')));
      const alike = () => cardsIn(page.find('shelf', run.strings['title.similar']))[0];
      await page.menu(await run.until(alike), 'watched');
      await run.until(() => alike().props.watched === true && alike().props.progress === undefined);
    });
  });

  test("an episode's row, and the next episode over it", async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await run.mount({ kind: 'search', query: 'Hillbillies' });
      await page.press(await run.until(() => page.find('card', { id: ID.show })));
      const row = () => cardsIn(page.find('list', s['series.episodes']))[1];
      await page.menu(await run.until(row), 'watched');
      await run.until(() => row().props.watched === true && page.find('button', s['play.play_episode'].replace('{code}', 'S2 E1')));
    });
  });

  test('in a random order, which is not dealt again, the card changes where it stands', async () => {
    const fake = fakePlex();
    await watch(viewer(fake, { views: { [ID.movies]: { sortBy: 'random', descending: false, unwatched: false, genre: '' } } }), async (run) => {
      const s = run.strings;
      const page = await library(run, 'Films');
      const asked = lists(fake).length;
      await page.menu(page.find('card', 'Charade'), 'watched');
      await run.until(() => page.find('card', 'Charade').props.watched === true);
      expect(lists(fake).length).toBe(asked);
      await page.toggle(page.find('switch', s['library.unwatched']), true);
      await run.until(() => titles(page.find('grid', 'Films')).length === 3);
      await page.menu(page.find('card', 'Napoleon'), 'watched');
      await run.until(() => !titles(page.find('grid', 'Films')).includes('Napoleon'));
    });
  });

  test('a long unwatched list loses the title marked, and its next page misses none', async () => {
    const fake = fakePlex();
    for (let i = 0; i < 400; i++) fake.items[`9${1000 + i}`] = { ratingKey: `9${1000 + i}`, type: 'movie', title: `Reel ${i}`, titleSort: `Z${1000 + i}`, addedAt: 1 };
    await watch(viewer(fake, { views: { [ID.movies]: { sortBy: 'titleSort', descending: false, unwatched: true, genre: '' } } }), async (run) => {
      const page = await library(run, 'Films');
      const shown = () => titles(page.find('grid', 'Films'));
      for (const n of [120, 180, 240, 300, 360]) {
        await page.fire(page.find('grid', 'Films'), 'end');
        await run.until(() => shown().length === n);
      }
      await page.menu(page.find('card', 'Reel 7'), 'watched');
      await run.until(() => shown().length === 359);
      await page.fire(page.find('grid', 'Films'), 'end');
      // All but the one marked and the one watched before.
      await run.until(() => shown().length === 403);
      expect(shown()).not.toContain('Reel 7');
    });
  });

  test('a mark the server did not take is said so, and the card stays', async () => {
    const fake = fakePlex();
    await watch(viewer(fake), async (run) => {
      const page = await library(run, 'Films');
      fake.fail(500, /scrobble/);
      await page.menu(page.find('card', 'Charade'), 'watched');
      await run.until(() => run.toasts.includes(run.strings['error.unreachable']));
      expect(page.find('card', 'Charade').props.watched).toBeFalsy();
    });
  });
});
