# Stage 5: players move their own tokens

Date: 2026-12-06. Status: built without approval; for review. The user opted out of questions; every
decision they did not make is listed under "Calls made without the user".

## Intent

At the table everyone is on the same Wi-Fi and the DM has opened the live table (stage 4a). The DM
ticks **Shared with players** on one battle map. Each player then sees that map in Heroes Toolbox,
as much of it as the DM has revealed, and drags their own character's token. The DM sees the move at
once on their Maps tab and on the player screen, and can lock movement on that map at any time.

Feature (number from the original list): 24 players move their own tokens from their PCs. This is the
last roadmap stage, so it ends by setting both apps to version 1.0.0.

## Goals, non-goals, anti-goals

- Goals: a shared map on each player's PC over the existing live link, showing only the revealed
  picture, visible tokens, shown templates and revealed pins; a player moving their own token; the DM
  choosing which map is shared and whether players may move.
- Non-goals: players moving anyone else's token, measuring or placing templates; a DM approval queue;
  movement speed or difficult terrain; players seeing the map while not connected; more than one
  shared map at a time; internet play; phones or browsers.
- Anti-goals: a fogged pixel of the map picture leaving the DM's PC; a hidden token, a fogged token or
  pin, an unrevealed pin, a pin's wiki page, a map's name or id, a token's owner id, or the original
  picture's hash reaching a player; a player moving a token that is not theirs, onto a fogged cell or
  off the grid; a player's move lost because the DM's renderer and main both wrote prep; anything
  random; a new npm package; an old prep or character file changed or marked damaged.

## What exists (read before designing)

- Live link (`shared/live/protocol.ts`, `main/live/{server,client,host,store}.ts`): HTTP plus
  server-sent events. Server messages `view`, `gift`, `bye`; client messages `ack`, `claim`, `leave`;
  every message goes through a hand-written validator. Limits: event 8 MiB (client side), send body
  16 KB, reply 16 KB, 10 players, per-address connection cap, wrong-code rate limits. `PROTOCOL = 1`
  is checked at join and a mismatch is refused with "Update Heroes Toolbox / DMs Toolbox so both
  match". The server's `push()` rebuilds each player's view on every change and sends it only when its
  JSON differs from the last one sent on that stream. `host.ts` reads prep from the file
  (`readPrepFile`) and `saveDmPrep` in `main/index.ts` calls `live.liveChanged()`.
- Maps (`shared/rules/maps.ts`): `GameMap` with `tokens[].owner` (a party character id or null) and
  `hidden`; `moveToken` is the only function that moves a token and clamps to the grid;
  `tokenVisible`, `isRevealed`, `gridDims`.
- `shared/rules/screenView.ts`: `publicMap(map)` builds the player screen's map field by field from an
  allow-list (visible tokens without owner or hidden, shown templates whose origin is revealed,
  revealed pins on revealed cells, the fog bit set cut to the grid). It sends the original picture's
  hash name, because the screen is on the DM's own PC and draws fog over the whole picture.
- DM prep is written by the DM's renderer only: `dm/prepStore.ts` holds one module-level copy;
  `change(fn)` applies and saves at once. Main never writes prep on its own.
- `renderer/src/maps/MapLayers.tsx` draws a `PublicMap` (picture from `map-image://img/<id>`, grid,
  fog canvas, templates, tokens, pins); `dm/MapEditor.tsx` wraps it and turns pointer positions into
  cells.
- The `map-image:` protocol answers 403 in the players' build. The page CSP allows `img-src data:`.
- Players' side: `LiveSync.tsx` keeps the last view in a module store; `tabs/PartyTab.tsx` shows the
  join form, stash, quests and NPCs.
- The players' build aliases `dm/EncountersTab` (and two others) to a stub, so modules under `dm/`
  reached only through it are not shipped to players.

## Design

### What is shared

- `GameMap` gains an optional `players?: { shared: boolean; move: boolean }`. Missing means not
  shared. `readPrep` keeps a map whose `players` is missing; a `players` value that is not two
  booleans reads as missing (the map itself is kept). Old prep files open unchanged and get no damaged
  copy.
- **Shared with players** on the Maps tab sets `shared: true` on this map and `shared: false` on every
  other map, in one `change` (pure `shareMap(prep, mapId, on)`). Turning sharing on sets `move: true`
  the first time. **Players can move their tokens** toggles `move`. Both boxes sit next to **Show on
  screen**.
- Sharing is independent of the player screen: the DM can show one map on the screen and share
  another, or the same one.

### The picture: baked on the DM's PC, fogged pixels never sent

- The player gets a new picture, not the map file: the DM's renderer draws the map image scaled so its
  longer side is at most 3072 px, paints every output pixel that touches an unrevealed cell (or the
  strip left of and above the grid offset) solid black, and encodes it as JPEG (quality 0.85, then
  0.7, then 0.5 until it is at most 5 MiB). With fog off the whole scaled picture is sent.
- The black rectangles come from one pure function, `fogRects(map, outW, outH)`, which works in output
  pixels and rounds every rectangle outwards (floor the start, ceil the end). An output pixel that
  mixes a revealed and a fogged source pixel is therefore black; a revealed cell may lose a one-pixel
  rim, never the other way round. A brute-force unit test checks every output pixel of small maps.
- The bake runs in the DM's page, off the main thread where the browser allows: an `Image` of
  `map-image://img/<id>` and `img.decode()` (the CSP allows `map-image:` for images, not for `fetch`),
  `createImageBitmap` with `resizeWidth`/`resizeHeight`, an `OffscreenCanvas`,
  `convertToBlob({ type: 'image/jpeg' })`. It handles PNG, JPEG and WebP alike (main's `nativeImage`
  does not read WebP, and decoding a 50-megapixel picture in main would stall every IPC call).
- **Which picture is current.** `pictureKey(map)` is a string of the picture id, the grid size and
  offsets, whether fog is on, and the public fog bit set. The renderer bakes whenever the shared map's
  key differs from the last one it sent, and sends `livePicture(key, bytes)` to main. Main checks the
  bytes (JPEG header read by the existing `imageInfo`, each side at most 3072, at most 5 MiB), names
  the picture by the SHA-256 of its bytes (`<sha256>.jpg`, the same shape as stored map images), and
  keeps the newest two in memory (never on disk). Moving a token does not change the key.
- The server pairs a picture with the shared map only when its key equals `pictureKey` of the map in
  the prep file now. While they differ (the DM just changed fog and the bake is on its way) the server
  sends that player nothing new about the map, so a stale picture is never sent for new fog. The
  player keeps showing what they already had.

### What players receive

- One pure function, `playerMap(prep, picture, characterId)`, builds everything a player gets about
  the map. It starts from `publicMap(map)` (so the allow-list rule stays written once), then replaces
  the image with the baked picture's name and the original size, and gives each token `mine: boolean`
  (owner equals this player's character) instead of any owner id. It returns `{ kind: 'none' }` (no
  map shared), `{ kind: 'wait' }` (picture not ready for this fog) or `{ kind: 'ready', map }`.
  Token and template colours that are not `#rrggbb` become grey, so nothing but a colour reaches a
  style.
- `PlayerMap = { picture: { id, width, height }, cols, rows, grid, fog, canMove, tokens: { id, label,
  color, size, col, row, mine }[], templates, pins: { id, label, x, y }[] }`. No map name or id, no
  pin page, no hidden or fogged token, no owner id, no original picture hash. The fog bit set is still
  sent so the player's page darkens the same cells the picture has black (it carries no pixels).
- Two new server messages: `picture` `{ hash, width, height, data }` (`data` base64 JPEG, at most
  5 MiB before encoding, so one event stays under the 8 MiB limit) and `map` `{ map: PlayerMap | null }`.
  On each push the server sends, per stream, the picture first if that stream has not had this hash,
  then the map if its JSON differs from the last one sent. The picture frame is built once per push,
  not once per player.
- The player's main process checks a `picture` message: the hash is 64 hex characters, the data is
  base64 of at most 5 MiB, starts with the JPEG marker `FF D8 FF`, and its SHA-256 equals the hash.
  Otherwise the message is invalid (counted like any unreadable event). The page receives the checked
  message and shows it as a `data:image/jpeg;base64,` URL; nothing is written to disk.

### Moving a token

- **Ruling: the move applies directly, no DM approval,** limited by these rules, all in one pure
  function `checkPlayerMove(prep, characterId, tokenId, col, row)`:
  - a map is shared and its `players.move` is on ("The DM has locked movement");
  - the token is on the shared map, its owner is this character, it is not hidden and the player can
    see it (`tokenVisible`) ("That is not your token");
  - `col`, `row` are whole numbers with the whole token inside the grid ("That is off the map");
  - with fog on, every cell the token would cover is revealed ("You cannot move into the fog").
  It returns the new prep (through `moveToken`) or the reason. No speed or distance limit: the DM
  watches the table, as with miniatures.
- New client message `move` `{ tokenId, col, row }` (integers 0..199). No character id is sent; the
  session's own character is used, as for `claim`.
- The server answers at once from the prep file: 409 with the reason if `checkPlayerMove` refuses,
  429 "Slow down" after 5 moves in one second from that session, else 200, and hands the move to main.
  Main sends it to the DM's window (`livePlayerMove` event). The DM's renderer applies it with
  `prepStore.change(p => checkPlayerMove(p, …) ok ? new prep : p)`, so the one writer of prep stays
  the renderer and a DM edit in flight is not lost. The save triggers the normal `liveChanged` push,
  so every player and the player screen see the move, and the DM's Maps tab redraws from the store.
- The DM's handler is registered at module level in `dm/liveMaps.ts`, which also runs the picture
  bake. It is imported by `dm/LiveTab.tsx` and `dm/MapsTab.tsx`, so it is loaded before the table can
  be opened and stays loaded when the DM leaves Encounters.
- The player's page does not move the token itself. It shows the token where it was dropped, dimmed,
  until the next `map` message; a refusal shows its reason under the map and the token goes back.

### Screens

- DM, Maps tab: **Shared with players** and **Players can move their tokens** boxes; under them a line
  "Players see this map" or, if the bake failed, why (for example "This map is too detailed to
  share"). Live table tab: "Shared map: on" when a map is shared (no name needed; the DM knows).
- Player, Party tab: a **Map** section below the status line while connected and a map is shared:
  the map fills the width (up to 70% of the window height), drawn by `MapLayers` with the picture
  given as a `src` (new optional prop; the DM's uses stay as they are). The player's own token has a
  ring. With **canMove** the player drags their token (pointer capture, one `move` on release, same
  cell conversion as `MapEditor`); everything else is read-only. When not connected or nothing is
  shared the section is not shown; the map is never cached.

### Protocol version

- `PROTOCOL` becomes 2. A stage 4a app joining a stage 5 DM, or the other way round, gets the
  existing clear refusal "Update Heroes Toolbox / DMs Toolbox so both match" at join, instead of a
  player whose moves are answered 400. The join message and its check do not change.

### Security (additions to stage 4a's list)

- Unrevealed pixels stay on the DM's PC (bake plus `fogRects`, unit test plus e2e pixel check).
- `playerMap` sentinel test: every secret field (map name and id, original picture id, hidden token
  labels, fogged token labels, unrevealed pin labels, pin pages, owner ids, unshown templates) set to
  a sentinel; the serialised result never contains any of them.
- A player acts only on their own token, chosen by the session, never by the message.
- Every new message has a validator that builds a new object from known keys and never throws; the
  DM's own `livePicture` IPC input is checked in main the same way (key length at most 16 KB, bytes as
  above).
- The players' build: `livePicture` and the `livePlayerMove` event are refused there (`dmOnly`); the
  new DM code lives under `dm/`, reached only through `EncountersTab`.

### Tests

- Unit tests bind `127.0.0.1` only; e2e launches set `DND_LIVE_TEST_LOOPBACK=1`, as in 4a. Test
  pictures are generated by the tests (solid colours).

## Calls made without the user

| Call | Cost if wrong |
|---|---|
| Moves apply directly, no DM approval; only the player's own visible token, whole cells, inside the grid, not into fog; no speed limit. | A player can move further than their speed; the DM moves them back. An approval queue can be added in the same handler. |
| A player cannot move into a fogged cell, even one next to them. | Exploring into the dark needs the DM to reveal first (or move the token for them). |
| The DM's renderer bakes the fogged picture (canvas, JPEG), not main. | The bake depends on browser canvas behaviour; the e2e pixel check guards it. Main would need a decoder for WebP otherwise. |
| Picture at most 3072 px on its longer side, JPEG, at most 5 MiB. | Fine detail of very large maps is softer on players' PCs; the DM's own view is unchanged. |
| The whole picture is re-sent to every player after each fog change (once per change, not per move). | Up to about 5 MB × players per fog change on the Wi-Fi; fine on home Wi-Fi, slow on a weak one. |
| While a new picture is baking, players keep the old map state (tokens included) until it arrives. | Up to a second or two of delay after a fog change; a token moved meanwhile shows late. |
| One shared map at a time; sharing is separate from what the player screen shows. | The DM ticks a different map to switch; two boxes instead of one. |
| **Players can move** is on when a map is first shared. | The DM unticks it if they want a look-only map. |
| Players see the map only while connected; nothing is cached on their PC. | After the table closes the map is gone until the next session. |
| A move from a player that arrives while the DM's window is reloading is lost; the player's token goes back on the next push. | The player drags again. |
| `PROTOCOL` 2: stage 4a apps cannot join a stage 5 table. | Both apps must be updated together, which the 1.0.0 release does anyway. |
| Version 1.0.0 for both apps after this stage (roadmap: "when all five stages are done"). | If the user wanted another stage first, the version number is changed back in two files. |

## Done when

- The DM shares a map, a player in the players' build sees only the revealed part (pixel check on the
  received picture) and only visible tokens, drags their own token onto a revealed cell and the DM's
  Maps tab and prep file show it; a drag into fog, a drag after **Players can move** is unticked, and
  a move of another token are refused; unsharing removes the map from the player's screen. Unit tests
  for the rules, protocol, server and client; e2e for the main paths (`--grep-invert YouTube`), DM
  build against players' build on 127.0.0.1 with temp profiles.
- The `playerMap` sentinel test passes; the brute-force `fogRects` test passes.
- A stage 4a prep file opens and saves with no damaged copy; a 4a client is refused at join with the
  update message.
- No new npm package; both apps at version 1.0.0.

## Left to the builder

Layout within the existing style, wording, the ring style on the player's own token.
