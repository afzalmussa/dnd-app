# Stage 4a: Live Table Link Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** DMs Toolbox hosts a live table on the local network; Heroes Toolbox joins with a code; the DM sends items, coins and conditions onto a player's sheet exactly once, the party shares a stash with coin splitting, and players see the quests and NPCs the DM revealed.

**Architecture:** A `node:http` server in the DM's main process (POST to join and send, server-sent events to receive), a `node:http` client in the player's main process, and one shared module of hand-written message validators used on both sides. Pure rules (stash, split, gift apply, player view) in `app/src/shared/rules/partyLoot.ts`. Stash and gifts live in a main-owned file per campaign; quests and NPCs are optional lists in DM prep. Gifts are applied through the open sheet's `update()` and acknowledged only after the autosave wrote them.

**Tech Stack:** Electron, React, TypeScript, Node `http`/`crypto`/`os`, Vitest, Playwright. No new packages.

**Spec:** `docs/superpowers/specs/2026-12-06-stage-4a-live-link-design.md`

## Global Constraints

- No dice rolling in the app, nothing that rolls or picks a random result for a player or DM. Random tables show the table and take the number rolled at the table. (Music shuffle stays random.)
- Players' build (Heroes Toolbox, player edition) must not gain DM secrets; it excludes data-pack mm/** and dmg/**.
- No update may damage existing character files or user data. New fields are optional; old files open unchanged.
- No new npm packages unless the work is impossible without one (say why).
- 2024 rules. The DMG on this PC is the 2014 printing; encounter difficulty uses 2014 numbers unless a 2024 book is imported. Say so in the UI.
- Never commit data-pack/, PDFs/, ocr-cache/, reports/, .superpowers/, audio/. No book prose in tracked files. No names from the user's sample character sheets in code, tests or docs.
- Tests use temporary profiles only; never read or change real files under %APPDATA% or F:\DND. Never close programs the user has running.
- Network code in tests binds to 127.0.0.1 only (no Windows firewall prompt while the user is asleep). Never change firewall or system settings. Unit tests pass host `'127.0.0.1'` and port `0` to `createLiveServer`; every e2e launch sets `DND_LIVE_TEST_LOOPBACK=1`.
- Keep each file's existing line endings (many are CRLF).
- Version stays 0.2.0 until roadmap stage 5 is complete; stage 4a does not change it. The live link carries its own `PROTOCOL = 1`, never the app version.
- Commit on the current branch only. Never push, merge or switch branch. End commit messages with exactly:
  Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
- Every task ends with `npm run typecheck` (no errors) and `npm test` (all pass), run in app/.
- E2E: the test "YouTube music plays, and the bar can jump forward" fails because Google blocks this network's hidden window. Run e2e with --grep-invert YouTube. Never try to get past the block and never edit that test.
- Test fixtures use made-up characters, items, quests and NPCs, never text from a book.
- Every task updates its part of `README.md` (a new "Live table" section after "Encounters (DM)").
- Only revealed information reaches a player: nothing sent over the link is built outside `playerView` or a gift the DM made.

## Review Focus

- The DM closes the table or restarts DMs Toolbox while a gift is waiting: the gift is kept in the live file and reaches the player once after they join again. (Task 5 test "a pending gift survives a server restart and is applied once".)
- The player's save fails (folder gone) when a gift arrives: no ack is sent, the DM still shows it waiting, and once a save works it is acknowledged. (Task 5 test "no ack without a save that holds the gift".)
- The player switches to the Wiki while connected: the link stays; opening another character leaves the table. (Task 7 e2e.)
- The DM edits a quest's DM notes or unticks Revealed while players are connected: the next view drops it and never contains the notes. (Task 2 sentinel test, Task 4 test "changed() resends a view without hidden entries".)
- A DM prep file from stage 3 (no `quests`/`npcs`) and a character file without `liveGifts`: both open, and the first prep save makes no damaged copy. (Task 2 test.)

---

### Task 1: Protocol and message validation

**Files:**
- Create: `app/src/shared/live/protocol.ts`, `app/tests/unit/liveProtocol.test.ts`

**Interfaces (produces):**
- `PROTOCOL = 1`, `DEFAULT_PORT = 47474`, `LIMITS = { joinBody: 1024, sendBody: 16384, event: 1048576, reply: 16384, name: 100, text: 2000, condition: 40, id: 100, quantity: 999, weight: 1000, coins: 1000000, stash: 200, quests: 100, npcs: 200, players: 10, ackIds: 50 }`
- `interface ItemGift { name: string; quantity: number; weight: number; notes: string; itemId: string | null }`
- `type GiftContent = { kind: 'item'; item: ItemGift } | { kind: 'coins'; coins: Coins } | { kind: 'condition'; condition: string }`; `type Gift = GiftContent & { id: string }`
- `interface StashItem extends ItemGift { id: string }`
- `type QuestStatus = 'active' | 'done' | 'failed'`
- `interface PlayerView { you: string; players: string[]; stash: { items: StashItem[]; coins: Coins }; quests: { id: string; title: string; status: QuestStatus; text: string }[]; npcs: { id: string; name: string; text: string }[] }`
- `type ServerMessage = { type: 'view'; view: PlayerView } | { type: 'gift'; gift: Gift } | { type: 'bye'; reason: string }`
- `type ClientMessage = { type: 'ack'; giftIds: string[] } | { type: 'claim'; stashItemId: string } | { type: 'leave' }`
- `interface JoinRequest { protocol: number; code: string; characterId: string }`
- `cleanText(v: unknown, max: number): string | null` (null unless a string of at most `max` chars; strips C0 controls except `\n` `\t`, and DEL)
- `parseJoin(raw: unknown): JoinRequest | null`, `parseClientMessage(raw: unknown): ClientMessage | null`, `parseServerMessage(raw: unknown): ServerMessage | null`, `parseGiftContent(raw: unknown): GiftContent | null` — each builds a new object from known keys only; any bad field rejects the whole message; an unknown `type` gives null.
- `isPrivateAddress(ip: string): boolean` (spec's list, including `::ffff:`-mapped IPv4)
- `parseHostInput(text: string): { host: string; port: number } | null` (private IPv4 literal or `127.0.0.1`, optional `:port` 1–65535, default `DEFAULT_PORT`; no host names)
- `normalizeCode(text: string): string` (upper case, dashes and spaces removed)

- [ ] **Step 1: Failing tests** in `liveProtocol.test.ts`:
  - `parseClientMessage({ type: 'ack', giftIds: ['a'], extra: 1 })` → `{ type: 'ack', giftIds: ['a'] }` (extra dropped); 51 ids → null; an id of 101 chars → null; `{ type: 'moveToken' }` → null; `'x'`, `null`, `[]` → null.
  - `parseServerMessage` of a view with an item quantity `1.5`, `0`, `1000` → null; coins `-1` or `1000001` → null; a quest status `'secret'` → null; 201 stash items → null; a valid view round-trips equal; a gift of kind `'xp'` → null; `{ type: 'screen' }` → null (ignored by old clients).
  - `cleanText('a\u0000b\nc\t', 10)` → `'ab\nc\t'`; `cleanText('x'.repeat(11), 10)` → null; `cleanText(5, 10)` → null; `cleanText('<b>hi</b>', 20)` → `'<b>hi</b>'` (kept as text, never parsed).
  - `parseJoin({ protocol: 1, code: 'abcd-efgh', characterId: 'id' })` keeps the raw code (normalised by the server); missing `characterId` → null.
  - `isPrivateAddress`: true for `127.0.0.1`, `10.1.2.3`, `172.16.0.1`, `172.31.255.255`, `192.168.1.20`, `169.254.1.1`, `::1`, `fe80::1`, `fd00::1`, `::ffff:192.168.1.5`; false for `172.32.0.1`, `8.8.8.8`, `100.64.0.1`, `::ffff:8.8.8.8`, `2001:db8::1`, `''`, `'localhost'`.
  - `parseHostInput('192.168.1.20')` → port 47474; `'192.168.1.20:5000'` → 5000; `'8.8.8.8'`, `'example.com'`, `'192.168.1.20:70000'`, `'file:///c:/x'` → null.
  - `normalizeCode(' abcd-efgh ')` → `'ABCDEFGH'`.
- [ ] **Step 2:** `npx vitest run liveProtocol` fails (module missing).
- [ ] **Step 3: Implement** `app/src/shared/live/protocol.ts` (no Node or Electron imports; `Coins` from `../schema/character`). Integers via `Number.isInteger` and range checks; weight any finite number 0..1000.
- [ ] **Step 4:** `npx vitest run liveProtocol` passes; `npm run typecheck`, `npm test` pass.
- [ ] **Step 5:** Commit "Live link protocol and validation".

### Task 2: Party rules: stash, coin split, gifts, player view; quests and NPCs in prep

**Files:**
- Create: `app/src/shared/rules/partyLoot.ts`, `app/tests/unit/partyLoot.test.ts`
- Modify: `app/src/shared/rules/dmPrep.ts`, `app/tests/unit/dmPrep.test.ts`, `app/src/shared/schema/character.ts` (`liveGifts?: string[]`)

**Interfaces:**
- Consumes: Task 1 types.
- Produces:
  - In `dmPrep.ts`: `interface Quest { id: string; title: string; status: QuestStatus; revealed: boolean; text: string; dmNotes: string }`, `interface Npc { id: string; name: string; revealed: boolean; text: string; dmNotes: string }`; `DmPrep` gains `quests?: Quest[]; npcs?: Npc[]`; `readPrep` sets each only when the key is in the file (bad entries dropped).
  - `interface GiftRecord extends Gift { characterId: string; status: 'pending' | 'delivered'; at: number; from: 'dm' | 'claim' }`
  - `interface LiveData { stash: { items: StashItem[]; coins: Coins }; gifts: GiftRecord[] }`; `emptyLive(): LiveData`; `readLive(raw: unknown): LiveData` (bad entries dropped, unknown keys kept)
  - `splitCoins(coins: Coins, ways: number): { share: Coins; left: Coins }`
  - `stashAdd(d: LiveData, add: { item: ItemGift } | { coins: Coins }, id: string): LiveData`; `stashRemove(d, stashItemId): LiveData`
  - `sendGift(d, characterId: string, content: GiftContent, id: string, at: number): LiveData`
  - `splitToParty(d, characterIds: string[], newId: () => string, at: number): LiveData` (one coins gift per character, only when its share is not all zero; stash keeps `left`)
  - `claimItem(d, stashItemId: string, characterId: string, id: string, at: number): LiveData | null` (null when the row is gone)
  - `markDelivered(d, characterId: string, giftIds: string[]): LiveData` (only that character's pending gifts)
  - `forgetGift(d, giftId: string): LiveData`; `pendingFor(d, characterId): Gift[]` (no `characterId`/`status` fields in the result)
  - Delivered records beyond the newest 100 are dropped by every op; pending never are.
  - `applyGift(c: CharacterFile, gift: Gift): boolean` (mutates the draft; false and no change when `c.liveGifts` has the id; item → new inventory row with `newId()`, `equipped: false`, `attuned: false`; coins added per denomination; condition added if absent; id appended and list cut to the newest 200)
  - `playerView(prep: DmPrep, live: LiveData, you: string, players: string[]): PlayerView` (revealed quests sorted active, done, failed; revealed NPCs by name; texts cut to `LIMITS.text`, lists to their limits)

- [ ] **Step 1: Failing tests** in `partyLoot.test.ts` (made-up names):
  - `splitCoins({ cp: 5, sp: 0, ep: 0, gp: 7, pp: 1 }, 2)` → share `{ cp: 2, gp: 3, pp: 0, … }`, left `{ cp: 1, gp: 1, pp: 1, … }`; `ways` 0 → share all zero, left unchanged.
  - `splitToParty` with 2 ids makes 2 pending coins gifts and leaves the remainder; with 3 gp among 5 makes no gifts.
  - `claimItem` twice on the same row: first returns data with the row gone and one pending item gift for that character; second returns null.
  - `markDelivered(d, 'a', [giftOfB])` leaves B's gift pending.
  - `applyGift` on a character: item adds one row; applying the same gift again returns false and the inventory length is unchanged; coins `{ gp: 10 }` on 5 gp → 15; condition `Poisoned` twice → once; a character without `liveGifts` works; 201 gifts keep the newest 200 ids.
  - Sentinel: a prep with a hidden quest, a revealed quest and NPC whose `dmNotes` are `'SECRET-SENTINEL'`, a hidden NPC named `'SECRET-SENTINEL'`, saved encounters and tables containing `'SECRET-SENTINEL'`: `JSON.stringify(playerView(...))` does not contain `'SECRET-SENTINEL'`; the revealed quest's `text` is present; `parseServerMessage({ type: 'view', view })` accepts it.
  - In `dmPrep.test.ts`: `readPrep({ encounters: [], tables: [], scenes: [] })` has no `quests` key and is deep-equal to its input (so `writePrepFile` makes no damaged copy); a quest with status `'x'` is dropped, the others kept; the stage 3 round-trip test still passes.
- [ ] **Step 2:** `npx vitest run partyLoot dmPrep` fails.
- [ ] **Step 3: Implement** the pure functions (no Node imports; ids passed in).
- [ ] **Step 4:** Tests pass; `npm run typecheck`, `npm test` pass.
- [ ] **Step 5:** Commit "Party loot, gift and player view rules".

### Task 3: Live file per campaign

**Files:**
- Create: `app/src/main/live/store.ts`, `app/tests/unit/liveStore.test.ts`
- Modify: `app/src/main/dmPrep.ts` (export `damagedName`), `app/src/main/backup.ts` (add `live` folder), `README.md` (Backups line)

**Interfaces:**
- Consumes: Task 2 `LiveData`, `readLive`, `emptyLive`; `readText`, `parse`, `damagedName` from `main/dmPrep.ts`.
- Produces:
  - `liveFolder(): string` (`join(app.getPath('userData'), 'live')`), `activeLiveFile(): string` (`<liveFolder>/<activeCampaignId()>.json`)
  - `readLiveFile(path: string): LiveData` (missing → empty; unparsable → renamed `.damaged-<time>.json`, empty returned; other read errors thrown)
  - `writeLiveFile(path: string, data: LiveData): void` (same damaged rules as `writePrepFile`, `.tmp` with `flush: true`, then rename)
  - `mutateLive(path: string, change: (d: LiveData) => LiveData | null): LiveData | null` (read, change, write; null from `change` writes nothing)

- [ ] **Step 1: Failing tests** in a temp folder (`mkdtempSync(join(tmpdir(), …))`): round trip; a file containing `{` is renamed to a `.damaged-` file and the next write leaves that file byte-for-byte; a file with one bad gift gets a damaged copy before the first write; `mutateLive` returning null leaves the file's mtime unchanged.
- [ ] **Step 2:** `npx vitest run liveStore` fails.
- [ ] **Step 3: Implement.** Keep the path-taking functions free of Electron so the test needs none (`liveFolder` is the only one using `app`). Backup: `collect(liveFolder(), 'live', entries)`.
- [ ] **Step 4:** Tests pass; `npm run typecheck`, `npm test` pass.
- [ ] **Step 5:** Commit "Live table file".

### Task 4: DM server

**Files:**
- Create: `app/src/main/live/server.ts`, `app/tests/unit/liveServer.test.ts`
- Modify: `app/src/main/party.ts` (`partyIndex()`)

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces:
  - In `party.ts`: `partyIndex(): Map<string, string>` (character id → name, readable sheets in the DM folder; empty in the players' build)
  - `bindTarget(env: NodeJS.ProcessEnv): { host: string; ports: number[] }` → `{ host: '127.0.0.1', ports: [0] }` when `env.DND_LIVE_TEST_LOOPBACK === '1'`, else `{ host: '0.0.0.0', ports: [47474 … 47483] }`
  - `makeJoinCode(): string` (8 chars from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` via `crypto.randomInt`)
  - `interface LiveServerDeps { host: string; ports: number[]; party(): Map<string, string>; prep(): DmPrep; read(): LiveData; mutate(change: (d: LiveData) => LiveData | null): LiveData | null; onChange(): void; allowAddress?(ip: string): boolean; now?(): number; newId?(): string }`
  - `interface LiveSessionInfo { characterId: string; name: string; address: string; streaming: boolean }`
  - `interface LiveServer { port: number; code(): string; newCode(): void; joinsClosed(): boolean; sessions(): LiveSessionInfo[]; changed(): void; kick(characterId: string): void; stop(): Promise<void> }`
  - `createLiveServer(deps: LiveServerDeps): Promise<LiveServer>` (tries `ports` in order on `EADDRINUSE`)
  - Server rules exactly as the spec's Security section: a remote address failing `allowAddress` (default `isPrivateAddress`) has its socket destroyed on `connection`; routes, status codes (400 bad JSON/message, 401 bad session or wrong code, 403 `Origin`/`Sec-Fetch-Site`/character not in DM folder, 404, 409 character already connected or item gone, 413, 415 not JSON, 429 rate limit or joins closed, 503 ten sessions), `maxHeaderSize: 8192`, `requestTimeout: 10000`, `headersTimeout: 5000`, `maxConnections: 40`, keep-alive comment every 20 s, one stream per session (a new one ends the old), session bound to address.
  - SSE frames: `data: <JSON>\n\n`; on stream open and on `changed()`: a `view` from `playerView(prep(), read(), name, connected names)`, then each `pendingFor` gift not yet sent on this stream. `kick` and `stop` send `bye` with a reason and end the stream.

- [ ] **Step 1: Failing tests** in `liveServer.test.ts`. Each test starts `createLiveServer({ host: '127.0.0.1', ports: [0], … })` with in-memory `read`/`mutate`, a party map `{ c1: 'Test Rogue', c2: 'Test Bard' }`, an injected clock, and stops it after; requests use `node:http` to `127.0.0.1:<port>`; a small helper reads SSE events.
  - "join with the code gets a session; a wrong code gets 401": the code with a dash and lower case also works.
  - "the sixth wrong code from one address in 10 minutes gets 429, and 5 minutes later it may try again".
  - "30 wrong codes close joins until newCode()": `joinsClosed()` true, a right code gets 429, after `newCode()` the new code joins.
  - "a request with an Origin header is refused" (403, on all three routes) and "an address that is not allowed is refused" (`allowAddress: () => false` → the socket is closed with no response).
  - "a 2 KB join body gets 413; a 17 KB send body gets 413; text/plain gets 415; bad JSON gets 400; type moveToken gets 400".
  - "a character not in the DM folder gets 403; a second join for c1 gets 409 until the first leaves or is kicked".
  - "protocol 2 is refused with a message naming the update".
  - "the stream starts with a view and the pending gifts of that character only" (a pending gift for c2 is not sent to c1).
  - "ack marks only the session's own gifts" (c1 acks c2's gift id → still pending).
  - "claim gives the item to the session's character once; the second claim gets 409".
  - "changed() resends a view without hidden entries": unticking a quest in `prep()` then `changed()` → the next view lacks it and the stream never contained `'SECRET-SENTINEL'`.
  - "stop() ends every stream with bye and frees the port".
  - `bindTarget({ DND_LIVE_TEST_LOOPBACK: '1' })` → `127.0.0.1`, `[0]`; `bindTarget({})` → `0.0.0.0`, 47474 first. (Assert only; never start a server on `0.0.0.0` in tests.)
- [ ] **Step 2:** `npx vitest run liveServer` fails.
- [ ] **Step 3: Implement** `server.ts` with `node:http` and `node:crypto` (`timingSafeEqual` on equal-length buffers for code and session secret). Read bodies with a byte counter that destroys the request past the limit. Rate-limit state is an in-memory `Map<address, number[]>` of failure times.
- [ ] **Step 4:** Tests pass; `npm run typecheck`, `npm test` pass.
- [ ] **Step 5:** Commit "Live table server".

### Task 5: Player client, ack after save, and the IPC wiring

**Files:**
- Create: `app/src/main/live/client.ts`, `app/src/main/live/host.ts`, `app/tests/unit/liveClient.test.ts`
- Modify: `app/src/main/index.ts`, `app/src/preload/index.ts`, `app/src/shared/api.ts`

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces:
  - `type LiveClientEvent = ServerMessage | { type: 'status'; state: 'connected' | 'reconnecting' | 'closed'; name?: string; reason?: string }`
  - `createLiveClient(onEvent: (e: LiveClientEvent) => void): LiveClient`
  - `interface LiveClient { join(address: string, code: string, characterId: string): Promise<{ ok: true } | { ok: false; error: string }>; leave(): void; claim(stashItemId: string): Promise<{ ok: true } | { ok: false; error: string }>; saved(character: CharacterFile): void; characterId(): string | null }`
    - `join` refuses (no request) unless `parseHostInput` accepts the address; maps 401/403/409/429/503 to plain messages ("Wrong code", "Your character is not in the DM's folder: press Send to DM", "Already connected from another PC", "Too many tries: wait 5 minutes", "The table is full").
    - Every event is `parseServerMessage`d; invalid ones are dropped; 20 invalid in a row, or one event over `LIMITS.event`, closes the link with a reason.
    - Reconnects after 1 s, doubling to 15 s, while the session is valid; 401 or `bye` → `closed` with the reason.
    - `saved(c)`: when `c.id === characterId()`, sends one `ack` with the received gift ids that are in `c.liveGifts`; failed acks are retried on the next `saved` or reconnect.
  - `host.ts` (DM side, the only place holding the server): `liveStart(): Promise<LiveStatus>`, `liveStop(): Promise<void>`, `liveNewCode()`, `liveKick(characterId)`, `liveStashAdd(add)`, `liveStashRemove(id)`, `liveSplit(characterIds)`, `liveSend(characterId, content)`, `liveForget(giftId)` (refused while that character is connected), `liveStatus(): LiveStatus`. Each mutation goes through `mutateLive(activeLiveFile(), …)` then `server?.changed()` and pushes `liveStatus` to the window. All throw in the players' build or when the role is not DM. DM input is passed through `parseGiftContent` / Task 1 validators.
  - `interface LiveStatus { open: boolean; code: string; addresses: string[]; joinsClosed: boolean; party: { characterId: string; name: string; connected: boolean; address: string | null }[]; stash: LiveData['stash']; gifts: GiftRecord[] }` (`addresses`: each non-internal private IPv4 from `os.networkInterfaces()` with `:port`, or `127.0.0.1:<port>` in loopback test mode)
  - `AppApi` additions: DM `liveStart`, `liveStop`, `liveNewCode`, `liveKick`, `liveStashAdd`, `liveStashRemove`, `liveSplit`, `liveSend`, `liveForget`, `liveStatus`, `onLiveStatus(cb): () => void`; player `liveJoin(address, code, characterId)`, `liveLeave()`, `liveClaim(stashItemId)`, `onLiveEvent(cb): () => void`.
  - `index.ts`: the `saveCharacter` handler calls `client.saved(character)` after the write succeeds; `saveDmPrep` calls `server?.changed()` after its write; `switchCampaign`/`deleteCampaign` and `before-quit` call `liveStop()` and `client.leave()`.

- [ ] **Step 1: Failing tests** in `liveClient.test.ts`, client against a real `createLiveServer` on `127.0.0.1` port 0 (the client accepts `127.0.0.1:<port>`), with `read`/`mutate` backed by Task 3's file in a temp folder:
  - "join and receive the view and a gift"; "a wrong code says Wrong code"; "an address outside the local network is refused without a request" (`8.8.8.8:47474` → error, server saw no connection).
  - "no ack without a save that holds the gift": after the gift event, `saved` of a character without the id sends nothing and the gift stays pending; `saved` with it → the live file shows it delivered.
  - "a pending gift survives a server restart and is applied once": send a gift, stop the server before any ack, start a new server on the same live file, join again, apply via Task 2 `applyGift` to one in-memory character, `saved`, then trigger `changed()`: the character has the item once and the file shows delivered.
  - "an invalid event is ignored and an oversized one closes the link" (server stub writing raw SSE on `127.0.0.1`).
  - "bye closes with the DM's reason; reconnect after a dropped stream keeps the session".
- [ ] **Step 2:** `npx vitest run liveClient` fails.
- [ ] **Step 3: Implement** client, host and wiring. The client uses `http.request` with `agent: false` and `headers: { Authorization, 'Content-Type': 'application/json' }`, never an `Origin`. Main sends `liveEvent` / `liveStatus` with `webContents.send` to the main window only.
- [ ] **Step 4:** Tests pass; `npm run typecheck`, `npm test` pass.
- [ ] **Step 5:** Commit "Live table client and wiring".

### Task 6: DM screens: Live table and Story

**Files:**
- Create: `app/src/renderer/src/dm/LiveTab.tsx`, `app/src/renderer/src/dm/StoryTab.tsx`
- Modify: `app/src/renderer/src/dm/EncountersTab.tsx` (`VIEWS` gains `live: 'Live table'`, `story: 'Story'`), `app/src/renderer/src/styles.css`, `app/tests/e2e/app.spec.ts` (`launch` and `relaunch` always pass `env: { ...process.env, DND_LIVE_TEST_LOOPBACK: '1' }`), `README.md` (new "Live table" section: opening, firewall "Private networks", code, sending, stash, Story)

**Interfaces:**
- Consumes: Task 5 `AppApi` DM calls and `LiveStatus`; Task 2 `Quest`, `Npc`; `useDmPrep()`; `listItems()`, `listConditions()`.
- Produces: no new interfaces.

- [ ] **Step 1: Failing e2e** "the DM opens the table, stocks the stash, queues a gift and writes a hidden quest" (DM build, one made-up party sheet `Test Rogue` in the DM folder): Encounters → Live table → **Open the table**: a code matching `/^[A-Z2-9]{4}-[A-Z2-9]{4}$/` and an address `127.0.0.1:<port>` show; **Add to stash** an item "Test lantern" ×2 and 7 gp; **Send** to Test Rogue 10 gp: listed as waiting; **Forget** removes it (not connected); Story → **New quest** "Find the bell", text "The bell is lost", DM notes "It is in the well", Revealed unticked; restart with the same profile: the table is closed, the stash and the quest are still there; `userdata/live/main.json` exists.
- [ ] **Step 2:** `npm run test:e2e -- --grep "opens the table"` fails.
- [ ] **Step 3: Implement.** Live table: Open/Close, code with **New code**, addresses, "Joins closed after too many wrong codes" notice, party list (connected, address, **Disconnect**), Send panel (party member; Item: item search or typed name, quantity, weight, notes; Coins: five boxes; Condition: list), gifts list (waiting/delivered, **Forget** only when waiting and not connected), Stash (items with **Remove**, coins, **Add to stash**, **Split coins** with party checkboxes defaulting to connected). Story: quests and NPCs lists with **New**, **Delete** (confirm), Revealed box, title/name, status (quests), "What the players know", "DM notes (never sent)". All text shown as React text.
- [ ] **Step 4:** The e2e passes; `npm run typecheck`, `npm test`, `npm run test:e2e -- --grep-invert YouTube` pass.
- [ ] **Step 5:** Commit "Live table and Story screens".

### Task 7: Player screens, and DM against players' build end to end

**Files:**
- Create: `app/src/renderer/src/LiveSync.tsx` (held in `App`, applies gifts, keeps the last view in a module store), `app/src/renderer/src/tabs/PartyTab.tsx`
- Modify: `app/src/renderer/src/App.tsx` (render `<LiveSync character={character} update={update} />` whenever a character is open, outside the screen switch), `app/src/renderer/src/sheet/Sheet.tsx` (`party` tab), `app/src/renderer/src/styles.css`, `app/tests/e2e/app.spec.ts`, `README.md` (players' part of "Live table")

**Interfaces:**
- Consumes: Task 5 player `AppApi`, Task 2 `applyGift`, Task 1 `PlayerView`.
- Produces: `useLiveView(): { view: PlayerView | null; status: LiveClientEvent & { type: 'status' } | null; seenAt: number | null }` (last view cached in `localStorage` `campaignKey('live.lastView')`).
- `LiveSync`: on `gift` → `update((c) => { applyGift(c, gift) })` only when the joined character id equals `character.id`; on unmount or when `character.id` changes → `api.liveLeave()`.

- [ ] **Step 1: Failing e2e tests** (DM build `'.'` against `playerBuild()`, both with temp profiles and `DND_LIVE_TEST_LOOPBACK=1`; the same made-up sheet `Test Rogue` (5 gp) seeded in the DM's DM folder and the player's save folder; a second sheet `Test Bard` in the DM folder only; read the code and address from the DM's page):
  - "a player joins with the code; a wrong code is refused": wrong code → "Wrong code"; right code → "Connected as Test Rogue" on the player, Test Rogue connected on the DM.
  - "the DM's item, gold and condition reach the sheet once, and typed edits stay": the player types in a Notes field, the DM at once sends item "Test rope" (notes "Fifty feet"), 10 gp and Poisoned; the player's inventory has one Test rope, coins 15 gp, Poisoned shows, the note is kept; the DM shows all three delivered; after the player's save the file on disk has one Test rope row and three `liveGifts`; the player **Leave**s and joins again: still one row.
  - "party loot is split and taken": DM stash 7 gp and "Test lantern"; Split coins between Test Rogue and Test Bard → stash 1 gp, Test Rogue's sheet 3 gp more; player Party tab → **Take** Test lantern → in inventory, gone from both stash lists.
  - "players see revealed quests and NPCs only": DM adds a revealed quest with DM notes "SECRET-SENTINEL", a hidden quest and a hidden NPC; the player's Party tab shows the revealed quest's title and text and `page.content()` never contains "SECRET-SENTINEL" or the hidden titles; unticking Revealed removes it from the player within 5 s.
  - "the link stays on the Wiki and ends when another character is opened, or the DM closes the table": player opens Wiki and back → still connected; DM **Close the table** → player shows "Not connected" with the reason.
- [ ] **Step 2:** `npm run test:e2e -- --grep "player joins|reach the sheet|party loot|revealed quests|link stays"` fails.
- [ ] **Step 3: Implement** the Party tab (Join the table: address (remembered in `localStorage` `live.address`), code, **Join**, status line, **Leave**; Stash with **Take**; Quests; NPCs; "Last seen <time>; not connected" when showing the cache) and `LiveSync`.
- [ ] **Step 4:** All five pass; `npm run typecheck`, `npm test`, `npm run test:e2e -- --grep-invert YouTube` pass.
- [ ] **Step 5:** Commit "Live table for players".
