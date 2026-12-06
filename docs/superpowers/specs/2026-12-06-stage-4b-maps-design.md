# Stage 4b: player screen and maps

Date: 2026-12-06. Status: built without approval; for review. The user was asleep and asked us to
carry on; every decision they did not make is listed under "Calls made without the user".

## Intent

At the table the DM has a second monitor (or a TV) facing the players. From DMs Toolbox the DM opens
a **player screen** on it and chooses what it shows: the initiative order, a handout (picture and
text), a battle map with a grid, tokens and fog of war, spell-area templates, or a world map with
pins. The DM works on their own screen, sees everything, and the player screen shows only what the
DM revealed. Each part is the smallest version that works at the table and reuses what exists.

Features (numbers from the original list): 19 player-facing screen, 22 battle map, 23 measuring and
spell-area templates, 25 world map with pins linking to wiki pages.

## Goals, non-goals, anti-goals

- Goals: the four features above, in the DM build, on the DM's PC.
- Non-goals: maps on the players' own PCs (stage 5 decides that with feature 24), players moving
  tokens (stage 5), token pictures (tokens are coloured discs with a label), freehand fog brushes,
  dynamic lighting or line of sight, hex grids, animated maps, drawing tools, a ruler shown on the
  player screen, several player screens, showing a wiki page on the screen, deleting image files
  that no map uses.
- Anti-goals: the player screen receiving anything the DM did not reveal (hidden tokens, fogged
  tokens and pins, DM notes, monster numbers, other maps, the map's name); loading an image from a
  path that came from anywhere but the DM's own file dialog; a map edit lost by switching screens,
  switching campaign or closing the app; the app freezing on a large image; anything random; a new
  npm package; changing the version (stays 0.2.0 until stage 5 is done).

## What exists (read before designing)

- Windows (`app/src/main/index.ts`): one main `BrowserWindow` (sandboxed, context-isolated, preload
  exposes exactly `AppApi`). The popped-out wiki is `window.open('')` plus a React portal
  (`PopoutWindow.tsx`): it runs in the main window's page, with all of its state. The hidden music
  window is the only other `BrowserWindow`. `setWindowOpenHandler` allows only `about:blank`.
- Images: the `wiki-file:` protocol serves image files from inside the two wiki folders only. The
  page CSP is `img-src 'self' data: wiki-file:`.
- DM prep: `<userData>/dm-prep/<campaignId>.json` through `readKept`/`writeKept` (`main/dmPrep.ts`):
  unreadable files are renamed `.damaged-<time>.json`, and a write first copies the file aside if
  `readPrep` would drop or change anything in it. `readPrep` passes entries through unchanged and adds
  an optional list only when the file has it (stage 4a's `quests`/`npcs`). The renderer holds one copy
  in `dm/prepStore.ts` (module level, so it survives switching screens); `change(fn)` saves at once.
  `saveDmPrep` already tells the live link that prep changed. Backups include `dm-prep`.
- Encounters (`dm/EncountersTab.tsx`): sub-tabs Fight, Prepared, Tables, Live table, Story. The fight
  is in `localStorage` (`campaignKey('encounter')`); `turnOrder(state)` gives the order and
  `state.turn` the current creature. Party rows come from `listParty()` (no character id today).
- Wiki: `openInWiki(area, path)` opens a page in a new wiki tab (used by scenes).
- Live link (stage 4a): HTTP plus server-sent events; everything a player receives is built by one
  pure function and checked by a sentinel test. Message types are added later by name.
- E2E: `launch(role, …)` with temp profiles; `app.evaluate` can replace `dialog.showOpenDialog` in
  the main process; a test already counts `BrowserWindow`s.

## Design

### The player screen is a second window on the DM's PC

- **Picked: a separate `BrowserWindow` with its own page and its own preload**, not the pop-out
  pattern. A pop-out runs inside the DM's page and holds all DM state; a separate window holds only
  what main sends it. Its preload exposes one function, `screenApi.onView(cb)`; it has no `AppApi`,
  so it cannot ask for anything. It is sandboxed, context-isolated, refuses new windows and
  navigation, and has `devTools` off in a packaged build.
- **Players do not get the map on their own PCs in 4b.** The table looks at the shared screen; the
  live link stays as stage 4a built it. Stage 5 adds a `map` message built by the same `publicMap`
  function (below), so the rule for what is public is written once.
- **One monitor or two.** On open, main lists the displays. With a second display the window opens
  full screen on it (the first display that is not the primary one). With one display it opens as a
  normal 1280×800 window that the DM can move, resize or cast; double-click toggles full screen. The
  window is not reopened by itself after a restart. Closing the main window closes it.
- **Purpose-built view.** Main builds the screen's whole content with one pure function,
  `screenView(prep, initiative)`, and sends it with `webContents.send`. It is rebuilt on every prep
  save, every initiative change and when the window opens. Nothing else is ever sent to that window.

### What the screen shows (feature 19)

- DM prep gains an optional `screen` setting: what to show (**Nothing**, a map, or a handout), and
  two boxes: **Initiative** (show the order) and **Enemy names** (off: enemies show as "Enemy").
- **Initiative**: the creatures that have an initiative number, in turn order, current one marked,
  and the round. Defeated enemies (0 HP) are left out. No hit points, AC or conditions. The Fight
  tab sends this list to main whenever the fight changes; main keeps the last one.
- **Handouts**: a title, text (up to 4000 characters, shown as plain text) and an optional picture.
  Kept in prep. **Show** puts one on the screen; **Nothing** clears it.
- A new **Player screen** sub-tab holds **Open the screen** / **Close the screen**, the Show choice,
  the two boxes and the handouts list.

### Images: copied in, checked, served by name only

- The DM picks a file in the app's own file dialog (PNG, JPEG or WebP). Main checks the size on disk
  (at most 40 MB) before reading, reads it without blocking (`fs.promises`), and reads the type and
  size from the file's own header bytes, not its extension. Refused: other types, a header that does
  not parse, a side over 10,000 pixels, more than 50 megapixels. The message says why.
- The file is copied to `<userData>/map-images/<campaignId>/<sha256>.<png|jpg|webp>` (written `.tmp`
  then renamed; the same picture twice is stored once). Prep stores only that name with its width and
  height. Backups add the `map-images` folder.
- A new `map-image:` protocol serves `map-image://img/<name>` from the active campaign's folder only;
  the name must match `^[0-9a-f]{64}\.(png|jpg|webp)$`, anything else is 403. No path from prep, IPC
  or a page is ever joined onto a folder. Both pages' CSP adds `map-image:` to `img-src`.
- Large images do not freeze the app: the copy and hash run asynchronously in main; pages draw maps
  with `<img decoding="async">` and wait for `img.decode()` before swapping a new image in; fog is a
  canvas of one pixel per grid cell, stretched over the image, so painting fog never touches the
  image's pixels.

### Battle map (feature 22)

- A **Maps** sub-tab lists the campaign's maps (**New map…** from an image, rename, delete with a
  question) and shows the chosen one with tools: **Move**, **Reveal**, **Hide**, **Measure**,
  **Template**, **Pin**, plus **Reveal all**, **Hide all**, and **Show on screen**. Scroll to zoom,
  drag with the right button to pan (view only, not saved).
- Grid: cell size in image pixels (8 to 1000), offset, shown or not, feet per cell (5). Columns and
  rows are counted from the image size; at most 200 each. Changing the grid so the count changes
  clears the fog (it asks first) and keeps tokens inside the map.
- Fog: on or off per map. Revealed cells are a bit set (one bit per cell, base64) in the map. Reveal
  and Hide drag a rectangle of cells. The DM sees fogged cells dimmed; the screen sees them black.
- Tokens: a label (up to 40 characters), colour, size in cells (1 to 4), cell position, **hidden**,
  and an **owner**: the character id of a party member's sheet, or none for the DM's own. **Add
  party** makes one token per party sheet (owner set, not hidden); **Add enemies** makes one per enemy
  in the current fight (hidden until the DM shows it); **Add token** makes a blank one. Move drags a
  token and drops it on a cell. Positions are whole cells, changed only by one pure function
  `moveToken(map, tokenId, col, row)`, which clamps to the map: stage 5's remote move calls the same
  function after checking the owner.
- On the screen a token appears only if it is not hidden and at least one cell it covers is revealed
  (or fog is off). Hidden and fogged tokens are not in the view at all.

### Measuring and templates (feature 23)

- **Measure**: drag from cell to cell on the DM's view; the line shows the distance in feet. Each
  square counts as 5 feet, diagonals too. Not saved and not shown on the screen.
- **Template**: pick a shape (sphere or cylinder, cube, cone, line) and its size in feet (5 to 500),
  click the point of origin (snapped to half cells) and drag to aim (cones, lines and cubes; cubes
  snap to the four directions). The cells it covers are highlighted: a cell is covered when its
  centre is inside the shape or on its edge. A cone's width at any distance equals that distance; a
  line is 5 feet wide; a cube's origin is the middle of one face. Templates are saved on the map,
  each with **Shown on screen** (on when placed) and **Remove**.

### World map with pins (feature 25)

- A world map is a map like any other (usually grid hidden, fog off, no tokens). **Pin** places a pin
  with a label (up to 60 characters), an optional wiki page (My Notes or Party Wiki) and **Revealed**
  (off when placed). On the DM's view, clicking a pin with a page opens it in a new wiki tab, as
  scenes do. On the screen a pin appears only when revealed and not under fog, with its label only:
  never its page.

### Saving

- Maps, handouts and the screen setting live in DM prep (`maps?`, `handouts?`, `screen?`), added to
  the file only when first used, so older prep files open unchanged and get no damaged copy.
- Every change is a `prepStore.change`, made on release (pointer up, button, end of typing), not on
  every mouse move, so a drag is one save. The store is module-level and saves at once, so leaving
  the Maps tab mid-session loses nothing. Typed labels use `useDraft` (saved on leaving the box or the
  screen). `savePrepNow()` waits for the save in flight; switching campaign waits for it, as it does
  for the wiki.

## Calls made without the user

| Call | Cost if wrong |
|---|---|
| The player screen is a separate window with its own minimal preload, not the wiki's pop-out pattern. | A little more code (second page entry); none for the user. |
| Players do not see the map on their own PCs in 4b; only on the shared screen. | A group without a second screen has to wait for stage 5 for maps on their PCs. |
| Fog is drawn opaque over the whole image on the screen; the image file itself is not cut up. | If stage 5 sends maps to player PCs it must send only revealed parts (or bake the fog) so fogged pixels never leave the DM's PC. Recorded for stage 5. |
| Maps, handouts and screen settings live in DM prep, not a new file. | Prep file grows by a few KB per map; it is rewritten on every map change. |
| Images are copied into `<userData>/map-images/<campaignId>/`, named by content hash, and backed up. | Backups grow by the size of the map images; unused images are not deleted. |
| Limits: 40 MB file, 10,000 px a side, 50 megapixels, PNG/JPEG/WebP only; grid at most 200 × 200 cells. | A very large map must be shrunk first; GIF and SVG maps are refused. |
| Diagonals count 5 feet, like every square. | A table using the 5-10-5 variant counts by hand; one function to change. |
| A template covers a cell whose centre is inside it. | Edge cells differ from some VTTs; the DM decides at the table. |
| Fog is revealed and hidden by rectangles of whole cells; no brush, no line of sight. | Odd-shaped rooms take several drags. |
| Enemy tokens start hidden; party tokens start shown. Enemies show as "Enemy" in the initiative list unless **Enemy names** is ticked. | One click per enemy to show it. |
| Initiative on the screen comes from the Fight tab; it is empty until Encounters has been opened once after starting the app. | The DM opens Encounters before showing initiative (they open the screen from there anyway). |
| Tokens are coloured discs with a label; no token pictures. | Less pretty than a VTT; pictures can be added later with the same image import. |
| Party tokens' owner is the character id from the sheet in the DM folder (`PartyMember` gains `characterId`). | A character re-created with a new id needs its token re-added. |
| The screen window is not reopened after a restart. | One click per session. |
| Maps, Player screen are Encounters sub-tabs, like stages 3 and 4a. | One more click to reach them. |
| A pin's wiki page opens on the DM's PC only; the screen shows the label. | Showing a page to players stays the Party Wiki's job. |

## Done when

- The DM opens the player screen (one monitor in tests), shows the initiative, a handout, a battle map
  with grid, revealed area, tokens and a template, and a world map with revealed pins; each with unit
  tests for the rules and e2e tests for the main paths (`--grep-invert YouTube`).
- A sentinel test proves `screenView` never contains hidden tokens, fogged tokens or pins, unrevealed
  pins, pin pages, map names, unshown handouts or templates, or monster numbers; the screen window has
  no `window.api`.
- An image that is too big, of another type, or not an image is refused with a reason; `map-image:`
  refuses any name that is not a stored hash name.
- Tokens, fog, templates and pins survive switching screens, switching campaign and restarting.
- Importing and showing a 45-megapixel image causes no main-thread task over 1 second in the page.
- Old prep files open and save with no damaged copy. No new npm package; version 0.2.0.

## Left to the builder

Layout within the existing style, wording, token colours, the order of controls.
