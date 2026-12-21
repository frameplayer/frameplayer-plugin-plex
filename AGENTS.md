# For an agent

This is a plugin for Frame Player 2, made with `@frameplayer/plugin`. Before changing anything, read
`node_modules/@frameplayer/plugin/AGENTS.md`: what you may and may not do on the author's behalf, and where the
documentation is. Run commands with Bun: `bun run dev`, `bun run check`, `bunx fp-plugin validate`.

## This plugin

- `bun test` runs the plugin against a pretend Plex server and plex.tv (`tests/fake-plex.ts`); keep it green and add a
  test with every change of behaviour. `tests/live.test.ts` needs a real server: `dev/plex-up.sh`, then the command in
  the README.
- The server's documentation (https://developer.plex.tv/pms/) and the server itself differ in places: try a request on
  a real one before using it, and say in `src/plex/api.ts` where they differ.
- The viewer's tokens go in the `X-Plex-Token` header only: never into an address, the log or `storage`. A picture's
  address takes the transient token (`pictureToken`) and no other. The account's token goes to plex.tv only.
- Plex's marks: no logo of theirs, nothing drawn after it (its chevron, a play triangle in orange, black or grey), and
  the name only after one of our own, "Frame Player for Plex". Their terms ask for written permission for more.
  The icon (`dev/icon.svg`, from which `icon.png` is drawn) is Frame Player's own corners in its own orange: keep it
  redder than Plex's yellow, and without a play triangle.
- Never go around a refusal of the server to play: `decision` is asked before every film, and its words are shown.
- An answer a page does without is caught with `without` (`src/state/library.ts`), which lets a refused token through.
- A title's card gets its menu from `menuOf` (`src/components/cardMenu.ts`). A list that shows titles is read again
  when `plex.revision` moves, or takes the marks set here with `withMarks`: a mark set in a menu must not leave it old.
- A page keeps what it has read in its `memo` (`src/state/nav.svelte.ts`), so that the way back draws at once.
