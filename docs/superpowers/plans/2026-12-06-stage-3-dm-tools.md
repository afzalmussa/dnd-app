# Stage 3: DM Tools Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** DMs Toolbox rates encounter difficulty, keeps prepared fights, tracks legendary/per-day/recharge uses, edits homebrew monsters with a form, shows random tables that take the number rolled, starts a scene in one click, and shows the in-game date and weather.

**Architecture:** Pure rules in `app/src/shared/rules/` (difficulty, monsterUses, monsterForm, randomTables, calendar, dmPrep) with Vitest tests. DM prep (saved fights, tables, scenes) is one JSON file per campaign in the app data folder, read and written by `app/src/main/dmPrep.ts`. The Encounters screen gets sub-tabs Fight / Prepared / Tables. Calendar and weather are optional fields of the existing `campaign.json`. Difficulty numbers come from a new 2014 DMG import into the git-ignored data pack.

**Tech Stack:** Electron, React, TypeScript, Vitest, Playwright; Python + pymupdf for the import. No new packages.

**Spec:** `docs/superpowers/specs/2026-12-06-stage-3-dm-tools-design.md`

## Global Constraints

- No dice rolling in the app, nothing that rolls or picks a random result for a player or DM. Random tables show the table and take the number rolled at the table. (Music shuffle stays random.)
- Players' build (Heroes Toolbox, player edition) must not gain DM secrets; it excludes data-pack mm/** and dmg/**.
- No update may damage existing character files or user data. New fields are optional; old files open unchanged.
- No new npm packages unless the work is impossible without one (say why).
- 2024 rules. The DMG on this PC is the 2014 printing; encounter difficulty uses 2014 numbers unless a 2024 book is imported. Say so in the UI.
- Never commit data-pack/, PDFs/, ocr-cache/, reports/, .superpowers/, audio/. No book prose in tracked files. No names from the user's sample character sheets in code, tests or docs.
- Tests use temporary profiles only; never read or change real files under %APPDATA% or F:\DND. Never close programs the user has running.
- Network code in tests binds to 127.0.0.1 only (no Windows firewall prompt while the user is asleep). Never change firewall or system settings.
- Keep each file's existing line endings (many are CRLF).
- Version stays 0.2.0 until roadmap stage 5 is complete.
- Commit on the current branch only. Never push, merge or switch branch. End commit messages with exactly:
  Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
- Every task ends with `npm run typecheck` (no errors) and `npm test` (all pass), run in app/.
- E2E: the test "YouTube music plays, and the bar can jump forward" fails because Google blocks this network's hidden window. Run e2e with --grep-invert YouTube. Never try to get past the block and never edit that test.
- Test fixtures use made-up monsters, tables and numbers, never text or tables copied from a book.
- Every task updates its part of `README.md` (Encounters (DM), Sharing with the party, or a new "DM tools" section).

## Review Focus

- `dm-prep/<id>.json` is damaged (half-written, hand-edited): the app opens with empty prep, keeps the damaged file under another name, and the next save does not overwrite it. (Task 3 test.)
- A fight remembered in `localStorage` from before this stage (combatants without `used`/`spent`/`inLair`), and a `campaign.json` with only `gameMinutes`: both open and work; moving the clock keeps a calendar set earlier. (Task 4 and Task 6 tests.)
- A party member with no sheet in the DM folder, or an encounter with no enemies, or no `encounter-xp.json`: difficulty says what is missing and never shows a wrong band. (Task 2 tests.)
- A pasted table with Windows line endings, blank lines, `00`, en dashes, or a number outside every row: rows parse, the problem is listed, the lookup says "no row". (Task 7 tests.)
- A scene whose wiki page, sound or saved fight was deleted, or started while the wiki is popped out: the rest starts and the missing parts are named. (Task 8 e2e.)

---

### Task 1: Import the 2014 DMG encounter XP tables

**Files:**
- Create: `tools/book_import/parsers/encounter_xp.py`, `tools/book_import/tests/test_encounter_xp.py`
- Modify: `tools/book_import/import_books.py` (new `--only encounterxp`, also run by the full `dmg` import), `tools/book_import/sections.json` (`"dmg": { "encounter_xp": { "first": 84, "last": 85 } }`; confirm the pages in the PDF), `README.md` (Book import)

**Interfaces (produces):** `data-pack/dmg/encounter-xp.json` (git-ignored):
`{ "ruleset": "2014", "bands": ["Easy","Medium","Hard","Deadly"], "levels": [[e,m,h,d] × 20], "multipliers": [{ "minMonsters": 1, "x": … } × 6], "partyEdges": { "below": …, "above": … }, "source": { "book": "dmg", "page": n, "flags": [] } }`
- `parse_encounter_xp(lines: list[str], page: int, log: list) -> dict` (pure, from text lines; the threshold table, the multiplier table, and the two edge multipliers from the party-size paragraph)
- `validate_encounter_xp(data: dict) -> list[str]` (problems; empty when good)

- [ ] **Step 1: Failing tests** with made-up lines and numbers (not the book's): rows `1st 10 20 30 40` … `20th …`; split digits `1 50` → 150 and `1 ,400` → 1400 with a log entry each (reuse `fix_number` from `parsers/tables.py`); `l0` → 10; the multiplier rows `1 x1`, `2 x1.5`, `3-6 x2` … `15 or more x4` → `minMonsters` 1, 2, 3, 7, 11, 15; edges read from "multiplier of 5 for groups" / "multiplier of 0.5 for a single". `validate_encounter_xp` reports a missing level, a band that does not rise left to right, a level lower than the one before, multipliers not rising.
- [ ] **Step 2:** `.venv\Scripts\python -m pytest tools/book_import/tests/test_encounter_xp.py` fails.
- [ ] **Step 3: Implement.** Read the pages through the same page-text path as the other DMG parsers (text layer, OCR cache fallback). Write the file even with problems, with problems in `source.flags` and in the import report.
- [ ] **Step 4:** Tests pass. Run `.venv\Scripts\python tools\book_import\import_books.py --book dmg --only encounterxp` and check the file has 20 levels and no flags (fix by hand in `sections.json` repairs if the scan lost a digit). Run `npm run typecheck` and `npm test` in app/.
- [ ] **Step 5:** Commit "DMG encounter XP import" (Python and README only; never `data-pack/`).

### Task 2: Encounter difficulty

**Files:**
- Create: `app/src/shared/rules/difficulty.ts`, `app/tests/unit/difficulty.test.ts`
- Modify: `app/src/main/dataPack.ts` (`getEncounterXp`), `app/src/main/index.ts`, `app/src/preload/index.ts`, `app/src/shared/api.ts`, `app/src/renderer/src/dm/EncountersTab.tsx`, `app/tests/e2e/app.spec.ts`, `README.md` (Encounters)

**Interfaces:**
- Consumes: Task 1's file.
- Produces:
  - `interface EncounterXpTable { ruleset: string; bands: string[]; levels: number[][]; multipliers: { minMonsters: number; x: number }[] | null; partyEdges: { below: number; above: number } | null }`
  - `readEncounterXp(raw: unknown): EncounterXpTable | null` (null unless 20 levels each with `bands.length` numbers)
  - `interface Rating { band: string | null; total: number; adjusted: number; multiplier: number; thresholds: { band: string; xp: number }[] }` (`band: null` = below the first band)
  - `rateEncounter(table: EncounterXpTable, partyLevels: number[], enemyXp: number[]): Rating | null` (null when `partyLevels` is empty; levels clamped to 1..20; only `enemyXp > 0` count as monsters)
  - `AppApi.getEncounterXp(): Promise<EncounterXpTable | null>` (reads `dmg/encounter-xp.json`; null in the players' build or when missing/invalid)

- [ ] **Step 1: Failing unit tests** with a made-up table (`levels[i] = [10(i+1), 20(i+1), 30(i+1), 40(i+1)]`, multipliers `1:×1, 2:×1.5, 3:×2, 7:×2.5, 11:×3, 15:×4`, edges `0.5`/`5`): party [3,3,3,2] thresholds Easy 110, Deadly 440; four monsters of 100 XP → ×2, adjusted 800, band Deadly; one 50 XP monster for that party → ×1, band null; party of 2 with one monster → ×1.5; party of 2 with 15 monsters → ×5; party of 6 with one monster → ×0.5; enemies with 0 XP are not counted; `multipliers: null` → adjusted = total; empty party → null; level 0 and 25 are clamped. `readEncounterXp` rejects 19 levels, a non-number cell, and `null`.
- [ ] **Step 2:** `npx vitest run difficulty` fails.
- [ ] **Step 3: Implement** the rule, the IPC, and in the Fight bar beside Total XP: `<band> · adjusted N XP (<band> X, …)`, title/hint "2014 DMG numbers (the 2024 DMG is not imported)" when `ruleset === '2014'`; party levels from PC rows whose sheet is in the DM folder (`PartyMember.level`), others named "not counted: <name> (no sheet)"; no table: "Run the DMG import for difficulty (README)"; no enemies: nothing shown.
- [ ] **Step 4: E2E** "the DM sees an encounter's difficulty": DM, seed one character file (made-up name, level 3) in the DM folder, add a monster with XP; the bar shows one of the table's band names or "below" and the text "2014 DMG". Skip with a clear message if `data-pack/dmg/encounter-xp.json` is missing (same as the monster test relies on the MM import).
- [ ] **Step 5:** `npm run typecheck`, `npm test`, `npm run test:e2e -- --grep-invert YouTube` pass. Commit "Encounter difficulty".

### Task 3: DM prep file and saved encounters

**Files:**
- Create: `app/src/shared/rules/dmPrep.ts`, `app/src/main/dmPrep.ts`, `app/src/renderer/src/dm/prepStore.ts`, `app/src/renderer/src/dm/PreparedTab.tsx`, `app/tests/unit/dmPrep.test.ts`
- Modify: `app/src/shared/rules/encounter.ts`, `app/tests/unit/encounter.test.ts`, `app/src/main/index.ts`, `app/src/main/backup.ts`, `app/src/preload/index.ts`, `app/src/shared/api.ts`, `app/src/renderer/src/dm/EncountersTab.tsx`, `app/src/renderer/src/styles.css`, `app/tests/e2e/app.spec.ts`, `README.md`

**Interfaces (produces):**
- `interface SavedEncounter { id: string; name: string; enemies: Combatant[] }`
- `interface RandomTable { id: string; name: string; text: string }`
- `interface Scene { id: string; name: string; page: { area: 'notes' | 'party'; path: string } | null; music: { id: string; name: string; url: string } | null; loops: { id: string; name: string; url: string }[]; encounterId: string | null }`
- `interface DmPrep { encounters: SavedEncounter[]; tables: RandomTable[]; scenes: Scene[] }`; `emptyPrep(): DmPrep`; `readPrep(raw: unknown): DmPrep` (drops malformed entries one by one, keeps the rest)
- In `encounter.ts`: `saveFight(state: EncounterState, name: string, id?: string): SavedEncounter` (enemies only; `hp = hpMax`, `initiative = null`, `used`/`spent` removed; conditions and notes kept) and `loadFight(state: EncounterState, saved: SavedEncounter): EncounterState` (players kept with `initiative: null`, enemies get new ids, `round: 1`, `turn: 0`)
- Main: `getDmPrep(): DmPrep`, `saveDmPrep(prep: DmPrep): void` at `join(app.getPath('userData'), 'dm-prep', `${activeCampaignId()}.json`)`; write `.tmp` then rename; unparsable file renamed `<id>.damaged-<Date.now()>.json` first. Player edition: get returns `emptyPrep()`, save throws.
- `AppApi.getDmPrep(): Promise<DmPrep>`, `AppApi.saveDmPrep(prep: DmPrep): Promise<void>`
- Renderer: `useDmPrep(): { prep: DmPrep; change(update: (p: DmPrep) => DmPrep): Promise<void>; error: string }` (saves at once; shows the error and keeps the screen state if saving fails)
- EncountersTab gets sub-tabs `Fight | Prepared | Tables` (remembered per campaign as `campaignKey('encounters.view')`; Tables is filled in Task 7).

- [ ] **Step 1: Failing unit tests.** `readPrep(null)`, `readPrep({ encounters: 'x' })`, an encounter without `name`, a table whose `text` is not a string, a scene with a bad `page.area`: each gives a usable prep with the good entries kept. `saveFight` of a fight with two players and two hurt enemies with initiative returns two enemies at full HP, no initiative. `loadFight` keeps both players (initiative cleared), replaces old enemies, new ids differ from the saved ones, round 1. Main-process test for `saveDmPrep`/`getDmPrep` in a temp folder (inject the folder: export `prepFile(dir: string, id: string)` and pure `readPrepFile(path)` / `writePrepFile(path, prep)` so the test needs no Electron): round trip; a damaged file is renamed and the following write does not touch it.
- [ ] **Step 2:** `npx vitest run dmPrep encounter` fails.
- [ ] **Step 3: Implement.** Backup adds the active campaign's prep file as `dm-prep/<id>.json`. Fight bar: **Save fight…** (prompt for a name; same name asks to replace). Prepared tab: saved fights with enemy summary (`Goblin ×4, Bugbear`), total XP, the Task 2 rating for the current party, **Load** (confirm when the current fight has enemies) and **Delete** (confirm).
- [ ] **Step 4: E2E** "a fight saved before the session is loaded later": add two monsters, Save fight "Bridge", Clear enemies, restart the app with the same profile, Prepared → Load "Bridge": two enemies back at full HP; the file `userdata/dm-prep/main.json` exists; Back up now includes `dm-prep/main.json`.
- [ ] **Step 5:** typecheck, unit, e2e pass. Commit "Saved encounters".

### Task 4: Legendary, per-day and recharge tracking

**Files:**
- Create: `app/src/shared/rules/monsterUses.ts`, `app/tests/unit/monsterUses.test.ts`
- Modify: `app/src/shared/rules/encounter.ts` (optional `inLair?: boolean; used?: Record<string, number>; spent?: string[]` on `Combatant`; `nextTurn`), `app/tests/unit/encounter.test.ts`, `app/src/renderer/src/dm/EncountersTab.tsx`, `app/src/renderer/src/styles.css`, `app/tests/e2e/app.spec.ts`, `README.md`

**Interfaces:**
- `interface MonsterUse { key: string; label: string; kind: 'legendary' | 'perDay' | 'recharge'; max: number; recharge: string | null }` (`key: 'legendary'` for legendary actions, else the entry name; `recharge`: `'5–6'`, `'6'`, `'after a Short or Long Rest'`, or null)
- `monsterUses(m: MonsterStats, inLair: boolean): MonsterUse[]`; `hasLair(m: MonsterStats): boolean`
- `spendUse(state, id, key, max): EncounterState` (no more than `max`); `returnUse(state, id, key)`; `markSpent(state, id, key)`; `recharge(state, id, key)`; `setInLair(state, id, on)`
- `nextTurn` also sets `used.legendary = 0` on the combatant whose turn it becomes.

- [ ] **Step 1: Failing tests** with a made-up monster: unnamed legendary entry `Legendary Action Uses: 3 (4 in Lair). …` → max 3, 4 in lair; `Bite (Recharge 5–6)` and `(Recharge 5-6)` → recharge `5–6`; `Zap (Recharge 6)`; `Ward (2/Day, or 3/Day in Lair)` → 2 / 3; `Song (1/Day)`; `(Recharge after a Short or Long Rest)`; a monster without any → `[]`; `hasLair` true only when "in Lair" appears. `spendUse` stops at max; `nextTurn` refills only the new current creature's legendary uses, leaves per-day uses; a combatant without `used` (old stored fight) works with every function.
- [ ] **Step 2:** `npx vitest run monsterUses encounter` fails.
- [ ] **Step 3: Implement** the uses line on enemy rows (dots per use, click to spend/return; recharge chip click → spent), **In lair** box when `hasLair`, and on the current creature's row each spent recharge ability shows "roll d6: recharges on 5–6" with **Recharged** (none for "after a Short or Long Rest"; those return by clicking).
- [ ] **Step 4: E2E** seeds a homebrew monster in `content/monsters.json` (made-up: one legendary entry with 2 uses, `Zap (Recharge 5–6)`); add it and one player; spend both legendary dots; Next turn round to it: dots refilled; mark Zap spent, on its turn "recharges on 5–6" shows, Recharged clears it.
- [ ] **Step 5:** typecheck, unit, e2e pass. Commit "Legendary and recharge tracking".

### Task 5: Homebrew monster form and Copy as new

**Files:**
- Create: `app/src/shared/rules/monsterForm.ts`, `app/src/renderer/src/editor/MonsterForm.tsx`, `app/tests/unit/monsterForm.test.ts`
- Modify: `app/src/renderer/src/editor/ContentEditor.tsx` (monster `form: true`, **Edit as JSON** switch, **Copy as new** for every kind), `app/src/renderer/src/dm/EncountersTab.tsx` (`homebrew` chip in Add enemy when `_origin !== 'book'`), `app/tests/e2e/app.spec.ts`, `README.md`

**Interfaces:**
- `blankMonster(): Record<string, any>` (MonsterStats shape: six abilities 10/0/0, empty sections, `source.book: 'user'`, `ruleset: '2024'`)
- `copyAsNew(entry: Record<string, any>): Record<string, any>` (id `''`, name + ` (copy)`, `source: { ...source, book: 'user', page: null, flags: [] }`, `_origin` removed; deep copy)
- `setScore(m, ability: string, score: number): m` (mod = floor((score−10)/2); a save that equalled the old mod follows the new mod, a different save stays)
- `legendaryUses(m): { uses: number; lair: number | null } | null` and `withLegendaryUses(m, uses: number | null, lair: number | null): m` (writes/removes the unnamed first `legendaryActions` entry `Legendary Action Uses: N (M in Lair).`, keeping the rest of that entry's text)

- [ ] **Step 1: Failing tests:** `copyAsNew` leaves the original unchanged; `setScore(…, 'str', 17)` → mod 3, save 3 when it was the mod, save 5 kept when proficient; `withLegendaryUses(m, 2, 3)` then `legendaryUses` → `{2, 3}`; `withLegendaryUses(m, null, null)` removes only the unnamed entry; the Task 4 `monsterUses` reads a form-made monster.
- [ ] **Step 2:** `npx vitest run monsterForm` fails.
- [ ] **Step 3: Implement** the form (fields listed in the spec; each section a list of name + text rows with add/remove; hint "write a recharge or per-day count in the name: Bite (Recharge 5–6), Ward (2/Day)"). The players' build still hides the Monsters kind.
- [ ] **Step 4: E2E** "a book monster is copied, changed and fought": Content editor → Monsters → a seeded homebrew monster → Copy as new → change HP and name → Save; Encounters → Add enemy finds the new name with a `homebrew` chip and its HP. Players' build test: the editor has no Monsters option (existing check extended if needed).
- [ ] **Step 5:** typecheck, unit, e2e pass. Commit "Homebrew monster form".

### Task 6: Calendar and weather

**Files:**
- Create: `app/src/shared/rules/calendar.ts`, `app/tests/unit/calendar.test.ts`
- Modify: `app/src/shared/api.ts` (`Campaign`), `app/src/main/party.ts` (`getCampaign`, `setCampaign`), `app/src/main/index.ts`, `app/src/preload/index.ts`, `app/src/renderer/src/dm/PartyView.tsx`, `app/src/renderer/src/tabs/FeaturesTab.tsx`, `app/tests/e2e/app.spec.ts`, `README.md` (Sharing with the party)

**Interfaces (produces):**
- `interface Calendar { months: { name: string; days: number }[]; year: number; month: number; day: number }` (month 0-based, day 1-based: the date of Day 1)
- `Campaign` becomes `{ gameMinutes: number; calendar?: Calendar | null; weather?: string }`
- `readCalendar(raw: unknown): Calendar | null` (months 1..100, names non-empty ≤ 40 chars, days integer 1..1000, start date inside the year)
- `parseMonths(text: string): { months: Calendar['months']; problems: string[] }` (`Hammer 30`, `Hammer, 30`, CRLF and blank lines allowed)
- `campaignDate(c: Campaign | null, minutes: number): string` (`3 Mirtul 1492, 09:30 (Day 12)` with a calendar; `formatGameTime(minutes)` without)
- `mergeCampaign(raw: unknown, change: Partial<Campaign>): Record<string, unknown>` (pure, in `calendar.ts`): the file's current fields plus the change; `gameMinutes` floored and ≥ 0; `weather` trimmed to 200 chars; `calendar` through `readCalendar` (`null` removes it); unknown fields kept.
- `setCampaign(change: Partial<Campaign>): void` writes `mergeCampaign(current file or {}, change)` (still DM only, `.tmp` then rename).
- `getCampaign()` returns `calendar` and `weather` only when valid.

- [ ] **Step 1: Failing tests:** a 3-month calendar (`A 10`, `B 1`, `C 20`; start year 5, month 0, day 9): minute 0 → `9 A 5, 00:00 (Day 1)`; day 3 → `1 B 5`; day 4 → `1 C 5`; day 2+31 → wraps to year 6; start on the last day of the year wraps next day; `parseMonths` reports a line without days; `readCalendar` rejects `days: 0`, empty months, a start day beyond the month. `mergeCampaign({ gameMinutes: 5, calendar: c, weather: 'Fog', extra: 1 }, { gameMinutes: 60 })` keeps `calendar`, `weather` and `extra`; `mergeCampaign(null, { gameMinutes: -3.7 })` → `{ gameMinutes: 0 }`; `{ calendar: null }` removes the calendar; a 300-character weather is cut to 200.
- [ ] **Step 2:** `npx vitest run calendar` fails.
- [ ] **Step 3: Implement.** DM view under the clock: **Calendar…** (months box, start year/month/day, Save, Remove calendar) and a **Weather** text box with Save. Players' Features tab clock line uses `campaignDate(await getCampaign(), gameMinutes(character))` and shows the weather after it (read once when the tab opens and on the existing 5 s campaign sync if one is in reach; otherwise on open).
- [ ] **Step 4: E2E:** DM sets a calendar and weather "Light rain", Advance 1440 min: the clock shows day 2 of the first month and the weather; `campaign.json` has `gameMinutes`, `calendar`, `weather`. Player with the same save folder: Features tab shows the date and "Light rain".
- [ ] **Step 5:** typecheck, unit, e2e pass. Commit "Calendar and weather".

### Task 7: Random tables

**Files:**
- Create: `app/src/shared/rules/randomTables.ts`, `app/src/renderer/src/dm/TablesTab.tsx`, `app/tests/unit/randomTables.test.ts`
- Modify: `app/src/renderer/src/dm/EncountersTab.tsx` (Tables sub-tab), `app/src/renderer/src/styles.css`, `app/tests/e2e/app.spec.ts`, `README.md`

**Interfaces:**
- Consumes: Task 3 `RandomTable`, `useDmPrep`; Task 6 `setCampaign({ weather })`.
- `interface TableRow { from: number; to: number; text: string }`
- `parseTable(text: string): { rows: TableRow[]; die: string; problems: string[] }` (prefix `N`, `N-M`, `N–M`, `N—M`, optional `:` `.` `)` after; `00` = 100; no prefixes at all → numbered from 1; `die` = `d4|d6|d8|d10|d12|d20|d100` when rows start at 1 and end on one of those, else `from–to`)
- `rowFor(rows: TableRow[], n: number): TableRow | null`

- [ ] **Step 1: Failing tests:** `1-3 A\r\n4 B\r\n\r\n5–6: C` → three rows, `d6`, no problems; plain lines `X\nY\nZ\nW` → 1..4, `d4`; `01–50 a\n51-99 b\n00 c` → `d100`, `rowFor(…, 100)` → c; `2 a\n3-12 b` → die `2–12`; a gap (1-2, 4-6) and an overlap (1-3, 3-6) are problems naming the numbers; mixed numbered and plain lines is a problem; `rowFor(rows, 7)` on a d6 → null; empty text → no rows, no crash.
- [ ] **Step 2:** `npx vitest run randomTables` fails.
- [ ] **Step 3: Implement** the Tables sub-tab: list (New, Rename, Delete with confirm), the chosen table's text editor (saved through `useDmPrep` after typing stops, 500 ms), its rows with the die heading and problems, a **Rolled** number box that highlights and scrolls to the row or says "No row for 13", and **Set as weather** on the highlighted row.
- [ ] **Step 4: E2E:** make table "Road" with three plain lines, type 2 in Rolled: line two is highlighted; Set as weather: `campaign.json` weather is that line; restart: the table is still there.
- [ ] **Step 5:** typecheck, unit, e2e pass. Commit "Random tables".

### Task 8: One-click scenes

**Files:**
- Create: `app/src/renderer/src/dm/SceneEditor.tsx`, `app/src/renderer/src/dm/startScene.ts`, `app/tests/unit/scene.test.ts`
- Modify: `app/src/shared/rules/dmPrep.ts` (`scenePlan`), `app/src/renderer/src/wiki/WikiView.tsx` (`openInWiki`), `app/src/renderer/src/dm/soundEngine.ts` (`startLoop`), `app/src/renderer/src/dm/PreparedTab.tsx`, `app/src/renderer/src/dm/EncountersTab.tsx` (prop `onShowWiki`), `app/src/renderer/src/App.tsx`, `app/src/renderer/src/dm/stub.tsx` (prop type), `app/tests/e2e/app.spec.ts`, `README.md`

**Interfaces:**
- Consumes: Task 3 `Scene`, `SavedEncounter`, `loadFight`, `useDmPrep`; `musicEngine.play`; `listSounds`, `listMusic`, `musicLinks`.
- `openInWiki(area: WikiArea, path: string): boolean` in WikiView: if a WikiView is mounted, opens the page in a new tab there and returns true; otherwise writes `openIn(readSession(stored), area, path, true)` to `campaignKey('wiki.session')` and returns false. Saves the shown page first (`saveWikiNow`).
- `soundEngine.startLoop(id: string, url: string): void` (no-op when already playing)
- `scenePlan(scene: Scene, have: { pages: Set<string>; sounds: Set<string>; encounters: Set<string> }): { missing: string[] }` in `shared/rules/dmPrep.ts` (pure; page keys are `${area}/${path}`) and `startScene(scene, …)` in `startScene.ts` that uses it: `soundEngine.stopAll()`, `startLoop` each found loop, `music.play(scene.music)` if set, `loadFight` the encounter (confirm if the fight has enemies; Cancel keeps the fight and starts the rest), `openInWiki`.
- `EncountersTab({ onShowWiki }: { onShowWiki: () => void })`; App passes `() => { if (!wikiPopped) { setShowWiki(true); setShowEncounters(false); setShowSound(false) } }`.

- [ ] **Step 1: Failing unit tests** for `scenePlan`: all present → no missing; deleted page, missing loop, and deleted saved fight are each named; a scene with nothing set → no missing.
- [ ] **Step 2:** `npx vitest run scene` fails.
- [ ] **Step 3: Implement** the scene editor (name; page from a list of My Notes and Party Wiki pages via `wikiTree`; music from saved links and folder songs; ambience checkboxes of sounds with `loop`; saved fight select) and the Prepared tab's scene list (**Start**, **Edit**, **Delete** with confirm). One message lists skipped parts.
- [ ] **Step 4: E2E:** seed a note `Tavern.md`, the test loop `Ambience/test_rain.wav`, the music folder; save a fight; make scene "Tavern night" with all four; Start: the wiki shows `Tavern.md` in a new tab, `Test rain` is playing on the Sound tab, a song is playing, the fight has the saved enemies. Second case: delete `Tavern.md` on disk, Start: message names the page, the rest starts. Third: with the wiki popped out, Start opens the page in the pop-out and the main window stays on Encounters.
- [ ] **Step 5:** typecheck, unit, e2e pass. Commit "One-click scenes".
