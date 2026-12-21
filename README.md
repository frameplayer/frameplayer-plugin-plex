<p align="center">
  <img src="icon.png" width="88" height="88" alt="">
</p>

<h1 align="center">Frame Player for Plex</h1>

<p align="center">
  Your own Plex Media Server inside <a href="https://frameplayer.app/v2">Frame Player 2</a>,<br>
  with no browser in between.
</p>

<p align="center">
  <a href="https://github.com/frameplayer/frameplayer-plugin-plex/releases/latest"><img src="https://img.shields.io/github/v/release/frameplayer/frameplayer-plugin-plex?label=release&color=f58a3c" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/languages-EN%20%C2%B7%20RU%20%C2%B7%20%E4%B8%AD%E6%96%87-f58a3c" alt="In English, Russian and Chinese">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/frameplayer/frameplayer-plugin-plex?color=f58a3c" alt="License: MIT"></a>
</p>

<p align="center">
  <a href="https://frameplayer.app/plugins/install#frameplayer/frameplayer-plugin-plex"><b>Install</b></a> ·
  <a href="https://frameplayer.app/v2">Frame Player 2</a> ·
  <a href="https://github.com/frameplayer/frameplayer-plugin-plex/releases/latest">Releases</a>
</p>

<p align="center">
  <img src="docs/title.jpg" width="820"
       alt="A film's page: rating, description, Resume, and the choice of soundtrack and subtitles">
</p>

<p align="center">
  <a href="docs/home.jpg"><img src="docs/home.jpg" width="24%"
     alt="Home: what you have begun and what is next in one row, the libraries, the latest of each"></a>
  <a href="docs/library.jpg"><img src="docs/library.jpg" width="24%"
     alt="A library as a grid, with sorting, a genre, unwatched and collections"></a>
  <a href="docs/series.jpg"><img src="docs/series.jpg" width="24%"
     alt="A show: the next episode, its seasons and episodes"></a>
  <a href="docs/search.jpg"><img src="docs/search.jpg" width="24%"
     alt="Search across films, shows and episodes"></a>
</p>

<p align="center">
  <sub>A film's page, Home, a library, a show and search, with an invented library. Press a picture for its full size.</sub>
</p>

**Unofficial.** Not made, endorsed or supported by Plex. Plex and Plex Media Server are trademarks of Plex, Inc.; the
name is used only to say what the plugin works with. The icon and the glyph are drawings of our own, and Plex's logo is
used nowhere. Made with `@frameplayer/plugin`.

## Installing

- **From this repository:** open [the install page](https://frameplayer.app/plugins/install#frameplayer/frameplayer-plugin-plex)
  and press the button (Frame Player 2.0.0-beta.108 or later).
- **From a file:** take `frameplayer.plex-<version>.fpplugin` from [the latest release](../../releases/latest) and open
  it, or drop it on the player.

The player asks before it installs anything: choose **Install and switch on**, then press the plugin's button on the
player's start screen.

## What a viewer gets

- **Sign in** with a code entered at plex.tv/link: the plugin never sees the password. Then one of the account's
  servers, at an address at home, from anywhere, or through Plex Relay; or an address typed by hand. The player asks
  before the plugin may connect to it.
- **Home**: Continue watching (what is under way and what is next, in one row, as Plex has them), the libraries of films
  and shows, each a grid with sorting, a genre and "unwatched", remembered per library, and its collections, then the
  latest of each. **Playlists** of video. **Search**, with people.
- **A title's page**: versions, soundtracks and subtitles to choose, Resume or From the beginning, mark as watched, the
  cast (each a way to everything they are in), More like this. **A show**: the next episode, its seasons and episodes.
- **A card's menu** (its “…” or a right click, in Frame Player 2.0.0-beta.119 or later): mark as watched or unwatched
  without opening the page, and open the title in Plex Web.
- **Playing**: the file as it is whenever the player decodes it; a converted stream under the limit set in the plugin's
  settings, or when the file did not play. Subtitle files beside the film, chapters, the opening and the credits where
  the server knows them (Skip), the whole show as the queue, a film's versions in the player's audio menu, and in a
  converted stream its soundtracks too.
- **Progress** goes to the server while a film plays, so every device goes on from the same place.
- **Watching together**: once you agree to show the room what you watch, the others who have an account on the same
  server can open the film with their own copy of the plugin. The room is told the film's number and the server's
  identifier, never its address or a token.

The server is always asked whether it will play a title. When it will not (playing away from home may need a paid
plan of Plex's), the plugin shows the server's own words and does not try another way.

### What it does not do

- Music, photos, live TV, and Plex's own free films.
- Choosing a profile of a Plex Home: the profile that entered the code is the one used.
- Favorites and folders: a Plex server has neither.
- Who a person was: the server knows only their name and portrait.

## What it has been tried on

- Plex Media Server 1.43.6 with no account, by the live tests: the pages, the marks, the progress, the file and the
  converted stream.
- The same server with a real account, by hand in the player: signing in by the code, an address typed, the pictures,
  playing a file, its progress, soundtracks and subtitles.
- Only against the pretend server, made after Plex's documentation: the addresses in the list of servers, playing away
  from home and through Plex Relay, the markers of openings and credits, a sign-in the server took back.

## What it can reach

plex.tv (the sign-in and the list of the account's servers) and the one address the viewer chooses and allows
(`userHosts`). Permissions: `net`, `storage`, `secrets` (the tokens), `player.open`, `playback` (the reports to the
server), `browser` (to open plex.tv/link, and a title's page in Plex Web, app.plex.tv, when you choose it: its address
names the server and the title, and carries no token), `toast`.

The tokens are kept in the system's keychain and sent in a header. The player sends no header with a picture, so a
picture's address carries a transient token instead, which the server makes for that and forgets within two days.

## Working on it

```bash
bun install
bun run dev       # builds at every change; the player loads each build with Settings → Plugins → Developer mode on
bun run check     # the types
bun test          # the plugin against a pretend server and plex.tv (tests/fake-plex.ts): no network
bun run pack      # the .fpplugin a viewer installs, and its hash
```

Bun 1.4 or later (`.prototools` pins it for proto).

### A real server to try it on

```bash
dev/plex-up.sh          # Docker and ffmpeg: http://127.0.0.1:32401, no account
PLEX_URL=http://127.0.0.1:32401 bun test tests/live.test.ts
dev/plex-up.sh down     # stop it and delete what it kept
```

The library is generated: test patterns named after public-domain titles. The live tests write marks and places and
take them back: give them a server made for it. They also ask plex.tv for one code, which nobody enters.

## Layout

| Path | What lives there |
|---|---|
| `plugin.json`, `locales/` | The manifest and the plugin's words (English, Russian, Chinese) |
| `src/plugin.ts` | The plugin: its section and search, its settings, `open` and `playback` |
| `src/plex/` | The server, one function per request (`api.ts`), plex.tv (`plextv.ts`), what the player decodes in the server's terms (`profile.ts`) |
| `src/lib/` | Pure: an item as a card and as a page (`items.ts`), the film the player is handed (`film.ts`), its numbers in the public catalogs (`ids.ts`) |
| `src/state/` | The session and sign-in, what the pages ask, playing and its reports, what the viewer set, where they are |
| `src/sections/library.svelte` | The section's root: the tabs and the pages gone to |
| `src/pages/`, `src/components/` | The pages |
| `tests/` | `*.test.ts` against the pretend server, `live.test.ts` against a real one |

The documentation of the kit: https://frameplayer.app/plugins/docs. Of the server: https://developer.plex.tv/pms/

## Licence

[MIT](LICENSE), the icon included.
