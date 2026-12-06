# Stage 4a: live table link

Date: 2026-12-06. Status: built without approval; for review. The user was asleep and asked us to
carry on; every decision they did not make is listed under "Calls made without the user".

## Intent

At the table everyone is on the same Wi-Fi. The DM opens the table in DMs Toolbox, players join from
Heroes Toolbox with a short code, and from then on the DM can hand out loot, gold and conditions
straight onto a player's sheet, the party sees its shared stash and splits coins, and players read
the quests and NPCs the DM has revealed. Stage 4a is the link and the three features that need it;
stage 4b (player screen, battle map, templates, world map) and stage 5 (players move their own
tokens) add message types to the same link later.

Features (numbers from the original list): 10 party inventory and shared loot with coin splitting,
11 DM sends items, gold and conditions to a player's sheet (XP is not sent: 12 was not chosen),
13 quest log and NPC list players can see.

## Goals, non-goals, anti-goals

- Goals: the live link (DM hosts on the local network, players join with a code), and features 10,
  11 and 13 over it.
- Non-goals: internet play, accounts, finding the DM's PC automatically (the player types the
  address shown on the DM's screen), phones or browsers as clients, XP, players putting their own
  items into the stash, players editing quests or NPCs, chat, anything from stage 4b or 5.
- Anti-goals: a server running when the DM has not opened the table; anything reachable from outside
  the local network; a player seeing DM notes, hidden quests or NPCs, monster HP or what is in a
  prepared fight; a player acting as someone else's character; a gift applied twice, lost silently,
  or written over a sheet with unsaved edits; a new npm package; a change to firewall or system
  settings.

## What exists (read before designing)

- Main process (`app/src/main/index.ts`) answers IPC from a sandboxed, context-isolated page; the
  preload exposes exactly `AppApi` (`app/src/shared/api.ts`). The renderer CSP has no `connect-src`
  beyond `'self'`, so the page cannot open network connections itself. Network code belongs in main.
- Character saving: the open character lives in `App.tsx` state; `update(fn)` applies a change to the
  newest state (`setCharacter(prev => …)`) and the autosave writes it 500 ms later through
  `saveCharacter` (`.tmp` then rename). `normalizeCharacter` keeps fields it does not know, so a new
  optional field survives older apps. `CampaignSync` shows the pattern for changes that come from
  outside: it calls `update`, never writes the file.
- The DM folder (`settings.dmFolder`, usually the shared Drive folder) holds each player's sheet,
  sent with **Send to DM**; `listParty()` reads it, read-only. Character ids are random UUIDs.
- DM prep: `<userData>/dm-prep/<campaignId>.json`, `readPrep` keeps unknown fields and drops bad
  entries; `writePrepFile` copies the file to `.damaged-<time>.json` first if `readPrep` would change
  it, so a new required field would make a spurious damaged copy of every old file. Backups include
  `dm-prep`.
- Editions: `PLAYER_EDITION` in main and renderer; the players' build aliases `dm/EncountersTab`,
  `dm/PartyView` and `dm/SoundboardTab` to a stub, so code under `dm/` reached only through those is
  not shipped to players. The data pack in the players' build has no `mm/**` or `dmg/**`.
- E2E (`app/tests/e2e/app.spec.ts`): `launch(role, seed, open, entry)` starts the app with a temp
  `--user-data-dir` and temp folders; `playerBuild()` builds the real players' build into
  `test-results/player-build` once per run and launches it with `entry`. Two apps can run at once
  (stage 3's calendar test does).

## Design

### Transport: HTTP with server-sent events, Node built-ins only

- The DM's main process runs a `node:http` server. Three routes, nothing else (404):
  - `POST /v1/join` `{ protocol, code, characterId }` → `{ session }` (an opaque
    `<sessionId>.<secret>`, 32 random bytes).
  - `GET /v1/events` with `Authorization: Bearer <session>`: a server-sent event stream, one JSON
    message per event, a comment line every 20 s to keep it open.
  - `POST /v1/send` with the same header: one client message.
- The player's main process is the client (`node:http` request). The page never talks to the network;
  it gets validated messages over IPC.
- Messages have a `type`. Server to player: `view`, `gift`, `bye`. Player to server: `ack`, `claim`,
  `leave`. A player's app ignores a server message type it does not know; the server answers an
  unknown client type with 400. Stages 4b and 5 add types (`screen`, `map`, `token`, `moveToken`…)
  on the same routes. `PROTOCOL = 1` changes only for a change old apps cannot ignore; a join with
  another protocol number is refused with "Update Heroes Toolbox / DMs Toolbox so both match".
- Why not WebSocket: Node has a WebSocket client but no server built in; hand-writing the framing is
  more code and more risk than SSE plus POST, and nothing here needs more than a few messages a
  second. Stage 5 token moves fit the same shape (POST a move, SSE the result).

### Turning it on and off

- Encounters gets a **Live table** sub-tab (DM build, role DM). **Open the table** starts the server;
  **Close the table** stops it and drops every player. It also stops on quit and on campaign switch.
  It never starts by itself.
- It listens on all IPv4 interfaces (`0.0.0.0`), port 47474 (the next free one up to 47483 if taken).
  The first time, Windows asks the DM to allow DMs Toolbox through the firewall: choose **Private
  networks** only. The app never changes firewall settings; the README says what to click.
- The screen shows the join code and the DM's addresses (each private IPv4 of this PC with the port,
  e.g. `192.168.1.20:47474`). The player types the address and the code.
- Test override: with the environment variable `DND_LIVE_TEST_LOOPBACK=1` the server binds
  `127.0.0.1` on a free port (port 0) and shows `127.0.0.1:<port>`. Every e2e launch sets it; unit
  tests start the server with host `127.0.0.1` directly. No test binds another address, so no
  firewall prompt appears.

### Security

Each rule below has a unit test (Tasks 1, 4, 5) and the main ones an e2e test (Task 7).

- **Only the local network.** The server destroys a connection whose remote address is not loopback,
  private or link-local (`127/8`, `10/8`, `172.16/12`, `192.168/16`, `169.254/16`, `::1`, `fc00::/7`,
  `fe80::/10`, and those as IPv4-mapped IPv6). The client refuses to connect to an address that is
  not a private IPv4 literal or loopback (no host names, so no DNS).
- **No browsers.** Any request carrying an `Origin` or `Sec-Fetch-Site` header is refused (403), so a
  web page a player has open cannot reach the server (this also stops DNS rebinding). No CORS headers
  are sent. Responses carry `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.
- **Join code.** 8 characters from a 31-letter alphabet without look-alikes (`ABCDEFGHJKMNPQRSTUVWXYZ23456789`,
  about 40 bits), from `crypto.randomInt`, new on every Open and on **New code**. Compared in constant
  time. Shown as `ABCD-EFGH`; dashes and case are ignored when typed.
- **Rate limiting.** Per remote address: after 5 wrong codes within 10 minutes that address gets 429
  for 5 minutes. Whole server: after 30 wrong codes since the code was made, all joins are refused
  until the DM presses **New code**, and the Live table tab says so. Correct joins never count.
- **Who you are.** A join names a character id. It is accepted only if a readable sheet with that id
  is in the DM folder; the name shown everywhere comes from that sheet, never from the network. One
  session per character: a second join for a connected character is refused (409) until the first
  leaves or the DM presses **Disconnect**. A session is bound to its character and to the remote
  address it joined from. Every player message acts only on the session's own character: `ack`
  marks only that character's gifts, `claim` creates a gift only for that character. No player
  message carries a character id. At most 10 sessions.
- **Sizes and validation, both directions.** Server: headers up to 8 KB, join body up to 1 KB, send
  body up to 16 KB (413 above), `requestTimeout` 10 s, `headersTimeout` 5 s, at most 40 connections,
  `Content-Type: application/json` required on POST. Client: one event up to 8 MiB, a response body
  up to 16 KB; more closes the connection. Every message is parsed by a hand-written validator
  (`app/src/shared/live/protocol.ts`) that builds a new object from known fields only, checks types,
  integer ranges and string lengths, strips control characters other than newline and tab, and
  rejects the whole message on any failure. The DM's own IPC input (what to send) goes through the
  same validators.
- **Nothing from the network is a path or HTML.** Ids from the network are only compared with ids
  in memory; no file name is built from network data (the live file is named by the campaign id).
  Every received string is shown as React text, never as HTML or Markdown.
- **Only revealed information goes to players.** Everything a player receives is built by one pure
  function, `playerView(prep, live, you, players)`, from: the party stash, quests and NPCs whose
  **Revealed** box is ticked (title or name, status, and the "What the players know" text only), and
  the names of connected players. DM notes, hidden entries, fights, monsters, tables, scenes, the
  campaign file and other players' character ids are never read into it. A unit test fills every
  secret field with a sentinel and checks that the serialised view never contains it. Gifts carry
  only what the DM chose to send.
- **The players' build hosts nothing.** Its main process refuses every DM live call; its screens
  have no Live table or Story tab (they are under `dm/`, reached only through `EncountersTab`).

### Gifts: exactly once, never over unsaved edits (feature 11)

- The DM picks a party member and sends an **item** (pick from the item list or type: name,
  quantity, weight, notes), **coins** (cp, sp, ep, gp, pp) or a **condition** (from the conditions
  list; added if the sheet does not have it). Each gift gets a UUID and is stored as pending in the
  DM's live file before anything is sent.
- The server sends a character's pending gifts when its stream opens and whenever the list changes.
  Delivery is at least once; applying is idempotent.
- The player's app applies a gift only through `update()` on the open character, exactly like the
  campaign clock: the change lands on the newest in-memory sheet, so typed but unsaved edits stay,
  and the normal autosave writes both. `applyGift` records the gift id in a new optional field,
  `liveGifts?: string[]` (newest 200), in the same change; a gift whose id is there is not applied
  again.
- The player's main process acknowledges a gift only after `saveCharacter` has written a sheet whose
  `liveGifts` holds that id (the save handler tells the live client). The DM marks it delivered on
  the ack. So a crash before the save loses nothing (the gift is still pending and comes again), and
  a crash after the save but before the ack only causes a resend, which is a no-op that still saves
  and acknowledges.
- The DM's tab shows each gift as waiting or delivered. A waiting gift for a character who is not
  connected can be **Forgotten**; one for a connected character cannot (it may be in flight). There
  is no recall of a delivered gift: the player deletes it from the sheet.
- The link belongs to the open character. It survives switching to the Wiki or Search (it is held in
  `App`, not in the sheet). Opening another character leaves the table.

### Party stash and coin splitting (feature 10)

- The stash belongs to the campaign and is kept in the DM's live file:
  `<userData>/live/<campaignId>.json` = `{ stash: { items: StashItem[], coins: Coins }, gifts: GiftRecord[] }`,
  written `.tmp` then rename; a file that cannot be read is renamed `.damaged-<time>.json` and never
  written over. Backups add the `live` folder. Only the main process writes it, so player claims and
  DM edits never race.
- DM: **Add to stash** (item or coins), **Remove**, and **Split coins** among the ticked party
  members (default: those connected). Each denomination is divided evenly and rounded down; what is
  left stays in the stash. Coins are never converted. Each share is a coins gift (above).
- Players see the stash on a **Party** tab. **Take** on an item moves the whole row to their own
  sheet: the server removes it from the stash and makes a gift for that player's character in one
  write, so two players pressing at once get it once (the second is told it is gone).
- The DM can stock the stash before the session with the table closed.

### Quests and NPCs (feature 13)

- DM prep gains two optional lists, edited on a **Story** sub-tab of Encounters:
  `Quest { id, title, status: 'active' | 'done' | 'failed', revealed, text, dmNotes }` and
  `Npc { id, name, revealed, text, dmNotes }`. `text` is what the players know, `dmNotes` is private.
  New entries start hidden. `readPrep` adds a list only when the file has one, so an old prep file is
  not marked damaged on its first save.
- Saving prep pushes a fresh view to every connected player.
- Players' **Party** tab lists revealed quests (active first, then done and failed) and NPCs, as plain
  text. The last view received is kept on the player's PC per campaign and shown when not connected,
  with "Last seen <time>; not connected".

### Player side

- **Party** tab on the sheet (both builds): **Join the table** with the address (remembered) and the
  code; a status line (`Connected as <name>`, `Reconnecting…`, `Not connected: <reason>`); **Leave**.
  Below: the stash with **Take**, quests and NPCs.
- The client reconnects by itself (1 s, doubling to 15 s) while the session is valid. When the DM
  closes the table, restarts, or disconnects the player, the session ends with a reason and the
  player joins again with the new code.

## Calls made without the user

| Call | Cost if wrong |
|---|---|
| HTTP POST plus server-sent events on `node:http`, not WebSocket or raw TCP. | Slightly more latency than WebSocket for stage 5 token drags; can add a route later without breaking 4a. |
| The player types the DM's address; no automatic discovery (no UDP broadcast). | One more box to fill at the start of a session; the address is remembered. |
| Fixed port 47474 (next free up to 47483); binds all IPv4 interfaces, no IPv6. | If the router gives players only IPv6 the link fails; unlikely on home Wi-Fi. |
| The table never opens by itself; the code changes on every Open. | One click and a new code each session. |
| A join is accepted only for a character whose sheet is in the DM folder; its name comes from there. | A new character must **Send to DM** (and Drive must sync) before it can join. |
| Character ids act as identity behind the code; one session per character; DM can disconnect. | A player who has another player's character file could join as them if that player is not connected; the DM sees who is connected and from which address. |
| 30 wrong codes close joins until **New code**. | Someone on the Wi-Fi guessing codes can make the DM press New code; they cannot get in. |
| Gifts are applied through the open sheet and acknowledged after the save, kept as ids in `liveGifts` (newest 200). | A pending gift waits while the player has another character open; it arrives when they open the right one and join. |
| No recall of a delivered gift; a waiting gift can be forgotten only while that player is offline. | A mistaken gift is deleted by hand on the sheet. |
| Conditions are only added, never removed, by the DM. | Ending a condition is the player's click, as today. |
| Item gifts carry what the DM typed or picked (name, weight, notes); book text is not copied. | The player reads the item's rules from the DM or from Search if their build has it. |
| Players cannot put their own items or coins into the stash; the DM adds them. | A few more DM clicks; a `deposit` message can be added later. |
| **Take** moves the whole row; coins in the stash leave only by the DM's split. | Splitting a stack of 10 arrows means the DM edits it; rare. |
| Coins are split per denomination, rounded down, never converted; the rest stays in the stash. | 7 gp among 2 leaves 1 gp in the stash instead of 5 sp each. |
| Stash and gift log live in `<userData>/live/<campaignId>.json` on the DM's PC, not in the Drive folder; quests and NPCs live in DM prep. | Not shared between DM PCs unless copied; both are in the backups. |
| Players see quests and NPCs only through the link, with the last view cached on their PC. | Between sessions a player sees the view from the last session; the wiki publish route still works. |
| Live table and Story are Encounters sub-tabs, as in stage 3. | One click more to reach them. |
| The app version stays 0.2.0; the link has its own `PROTOCOL = 1`, checked at join. | None: versions are not compared. |

## Done when

- The DM opens the table, a player in the players' build joins with the code, the DM sends an item,
  coins and a condition and each appears once on the sheet and in the saved file, edits typed just
  before stay; the stash is shared, split and taken; revealed quests and NPCs show and hidden ones do
  not. Each with unit tests for the rules and protocol and e2e tests for the main paths
  (`--grep-invert YouTube`), DM build against players' build, on 127.0.0.1 with temp profiles.
- A wrong code is refused, and the sixth wrong try from one address is rate-limited.
- Old character files and old DM prep files open and save unchanged except for the new optional
  fields when used; no damaged copy is made of an old prep file.
- No server runs unless the DM opened the table; no test binds anything but 127.0.0.1.
- No new npm package; version 0.2.0.

## Left to the builder

Layout within the existing style, wording, the order of fields in the forms.
