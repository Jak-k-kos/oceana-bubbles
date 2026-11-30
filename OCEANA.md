# Oceana Bubbles

A fork of **Stat Bubbles for D&D** by Seamus Finlayson
(https://github.com/SeamusFinlayson/Bubbles-for-Owlbear-Rodeo, version 1.9.13, licensed GPL-3.0).
This fork is licensed GPL-3.0 as well; the original LICENSE file is kept unchanged.
It is for one campaign's table and is not published to the Owlbear Rodeo store.

## What this fork changes

- Everything is served from a sub-path (`/oceana-bubbles/`), so it can live on GitHub Pages:
  `vite.config.ts` (base), `public/manifest.json` (paths, name, description, homepage),
  `package.json` (name), `src/background/contextMenuItems.ts`, `src/action/Header.tsx`,
  `src/background/background.ts` (paths built from `import.meta.env.BASE_URL`).
- New: `src/oceana/` keeps linked tokens in step with the Oceana Ship's Tools ledger (Firebase):
  - `core.ts` the plain rules of the sync (tested in the tools' test folder as owl_core_test.mjs),
  - `ledger.ts` the Firebase connection (the same public settings as the site's tools),
  - `sync.ts` the GM-only background sync and the "Link to the Ship's Tools" menu item,
  - `link.html`, `link.ts` the small window for linking a token.
  `background.ts` starts the sync. `firebase` was added to the dependencies.
- The bubbles' own token data is kept where the original keeps it, so tokens that already have
  stats keep them. Because of that, **remove the store version of Stat Bubbles from the room**
  before adding this one, or every token will wear two sets of bubbles.

## How the sync behaves

- Right-click a token (GM) > **Link to the Ship's Tools**, and choose a character, a crew or
  companion card, or a ship. Hit points, temporary hit points and Armor Class then follow the
  tools both ways; ships show their Hull Points. The maximum always comes from the tools.
- If both sides change at once, the tools win (the sheet is what counts at the table).
- One window in the room keeps the sync at a time: the GM's when the GM is there, otherwise one
  player's window, which every window in the room agrees on by itself. So the bubbles and the tools keep in step during a
  session even if the GM steps away; when nobody has the room open, nothing moves, and the two
  sides catch up the moment someone opens it (the tools win anything changed on both sides).
- A player's window can only change tokens that player is allowed to change in Owlbear. If the
  room's permissions stop players editing other tokens, changes made in the tools reach those
  tokens when the GM (or a player who may edit them) is next in the room. Changes made on tokens
  always reach the tools.
- The playtest copy of the tools has its own ledger: choose "the playtest copy" at the bottom
  of the link window, and the whole room follows that ledger instead.

## Putting it online (once)

1. On GitHub, make a new **public** repository named `oceana-bubbles` (another name works if
   `BASE` in `vite.config.ts` and the paths in `public/manifest.json` are changed to match).
2. Upload everything in this folder to it (the `dist` folder is optional; the workflow builds its own).
3. In the repository: Settings > Pages > Build and deployment > Source: **GitHub Actions**.
   The workflow in `.github/workflows/pages.yml` builds and publishes on every push to `main`.
4. In Owlbear Rodeo: Profile > Add Extension, and paste
   `https://jak-k-kos.github.io/oceana-bubbles/manifest.json`
   Then turn it on in the room (and turn the store's Stat Bubbles off there).
