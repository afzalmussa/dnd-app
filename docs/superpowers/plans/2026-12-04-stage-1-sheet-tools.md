# Stage 1: Sheet Tools Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove the app's dice and add search, item charges, companions, concentration, slot casting, level-up undo, Circle of the Land spells and Artificer infusions.

**Architecture:** Rules go in pure functions under `app/src/shared/rules/`, screens extend the existing React tabs, and new book data comes from the Python importer into `data-pack/`. No new libraries.

**Tech Stack:** Electron, React, TypeScript, Vitest, Playwright, Python with pymupdf (`.venv`).

**Spec:** `docs/superpowers/specs/2026-12-04-roadmap-and-sheet-tools-design.md`

## Global Constraints

- Nothing in either build rolls or picks a random result. Music shuffle is the only randomness.
- No new npm or pip packages.
- New character fields are optional; existing character files open unchanged.
- Players' build ships no monster data except beast stat blocks.
- Never commit `data-pack/`, `PDFs/`, `ocr-cache/`, `reports/`.
- Many source files use CRLF; keep each file's line endings.
- Version stays below 1.0 until roadmap stage 5 is done.
- Commands run in `app/` unless they start with `.venv`. Commits happen only if the user has asked for commits; end messages with the session's attribution line.
- Every task ends with `npm run typecheck` (no errors) and `npm test` (all pass).

## Review Focus

1. A character file from before this stage: opens, takes damage, rests and exports with no new fields present.
2. A typed die result that is blank, 0, negative or above the die's faces: rejected, nothing spent.
3. Casting with no unused slot of that level or higher: refused with a message, nothing changed.
4. Undo level up after the first level of a second class, and on a file with no snapshot: class row removed; no button.
5. A data pack without `conditions.json`, `beasts.json` or `infusions.json`: lists are empty, no crash.

---

### Task 1: Remove the dice

**Files:**
- Delete: `src/renderer/src/RollLog.tsx`, `src/renderer/src/rolls.ts`, `src/shared/rules/dice.ts`, `tests/unit/dice.test.ts`
- Create: `src/shared/rules/typedRoll.ts`, `src/renderer/src/common/RollBox.tsx`
- Modify: `App.tsx`, `SheetContext.tsx`, `sheet/TopBar.tsx`, `sheet/LeftColumn.tsx`, `tabs/CombatTab.tsx`, `tabs/SpellsTab.tsx`, `levelup/LevelUpWizard.tsx`, `shared/rules/encounter.ts` (drop `rollInitiative`), `styles.css`
- Test: `tests/unit/typedRoll.test.ts`, `tests/e2e/app.spec.ts`

**Interfaces:**
- Produces: `typedRoll(value: number | null, sides: number): number | null` (whole number from 1 to `sides`, else null).
- Produces: `RollBox({ sides: number; label: string; button: string; onRoll: (n: number) => void })`, a number box plus button, disabled while `typedRoll` is null.
- `SheetContextValue` becomes `{ character, update, editing }`.
- `deathSaveResult(c: CharacterFile, result: 'success' | 'failure' | 'nat20' | 'nat1'): void` in `shared/rules/hitPoints.ts`.

- [ ] **Step 1: Failing tests**

```ts
expect(typedRoll(7, 12)).toBe(7)
for (const bad of [null, 0, -1, 13, 2.5]) expect(typedRoll(bad, 12)).toBeNull()
// deathSaveResult, 2024 rules
deathSaveResult(c, 'nat1');  expect(c.state.deathSaves.failures).toBe(2)
deathSaveResult(c, 'nat20'); expect(c.state.hpCurrent).toBe(1); expect(c.state.deathSaves).toEqual({ successes: 0, failures: 0 })
// successes and failures never exceed 3
```

Remove the `rollInitiative` case from `tests/unit/encounter.test.ts`.

- [ ] **Step 2:** `npx vitest run typedRoll` fails (module missing).
- [ ] **Step 3: Implement.** Modifiers, damage and initiative become plain text. Hit Die spend uses `RollBox` and the existing `spendHitDie`. Level-up HP offers "Average" or a `RollBox`; delete "Roll again". Death saves get four buttons. Remove the roll log, advantage switch, crit button, dock settings and their styles. Show the Exhaustion D20 penalty as text next to the exhaustion control.
- [ ] **Step 4:** `npm run typecheck && npm test` pass. `Grep` for `rollD20|rollDice|RollLog` in `app/src` returns nothing.
- [ ] **Step 5:** e2e: opening a character shows no element with `.roll-log` and no button named "Roll". `npm run test:e2e` passes.
- [ ] **Step 6:** README: remove roll wording. Commit "Remove dice rolling".

### Task 2: Cast with spell slots, and concentration

**Files:**
- Create: `src/shared/rules/casting.ts`, `src/renderer/src/sheet/ConcentrationBar.tsx`
- Modify: `shared/schema/character.ts`, `shared/rules/hitPoints.ts`, `shared/rules/rest.ts`, `tabs/SpellsTab.tsx`, `sheet/TopBar.tsx`
- Test: `tests/unit/casting.test.ts`, `tests/e2e/app.spec.ts`

**Interfaces:**
- Schema: `PlayState.concentration?: { spellEntryId: string; name: string } | null`
- `slotOptions(c, spellLevel: number): number[]` (slot levels 1 to 9, at least `spellLevel`, with an unused slot)
- `castSpell(c, spellEntryId: string, how: number | 'ritual' | 'cantrip'): { ok: true; message: string } | { ok: false; reason: string }`
- `concentrationDC(damage: number): number`
- `endConcentration(c): void`

- [ ] **Step 1: Failing tests**

```ts
expect(concentrationDC(7)).toBe(10); expect(concentrationDC(31)).toBe(15); expect(concentrationDC(90)).toBe(30)
// slotsMax [2,1,0...], spellSlotsUsed [2,0,...]
expect(slotOptions(c, 1)).toEqual([2])
expect(castSpell(c, bless.id, 2).ok).toBe(true); expect(c.state.spellSlotsUsed[1]).toBe(1)
expect(c.state.concentration?.name).toBe('Bless')
const before = structuredClone(c); expect(castSpell(c, bless.id, 2).ok).toBe(false); expect(c).toEqual(before)
// ritual uses no slot; cantrip uses no slot; a slot below the spell's level is refused
// applyDamage to 0 HP clears concentration; longRest clears concentration
// a blank character with no `concentration` key takes damage and rests without error
```

- [ ] **Step 2:** `npx vitest run casting` fails.
- [ ] **Step 3: Implement.** Concentration and ritual come from `spell.details`. Warlock pact slots already live in `slotsMax`.
- [ ] **Step 4: Screens.** "Cast" on each prepared spell and cantrip opens a small chooser (slot levels, "Cast as ritual" when ritual) showing `higherLevels`. Confirm before replacing concentration. The result message has Undo, which restores the previous `spellSlotsUsed` and `concentration`. `ConcentrationBar` shows the spell with "End"; after the Dmg button it shows "Concentration save DC n" with "Held" and "Lost".
- [ ] **Step 5:** e2e: cast Bless, mark one slot used, take 24 damage, see "DC 12", press Lost, bar gone. All tests pass.
- [ ] **Step 6:** Commit "Cast with spell slots and track concentration".

### Task 3: Item charges and attunement limit

**Files:**
- Create: `src/shared/rules/charges.ts`
- Modify: `shared/schema/character.ts`, `shared/rules/rest.ts`, `tabs/InventoryTab.tsx`, `sheet/TopBar.tsx` (after a rest), `shared/api.ts` and `main/dataPack.ts` (`ItemInfo.charges: number | null`)
- Test: `tests/unit/charges.test.ts`, `tests/e2e/app.spec.ts`

**Interfaces:**
- Schema: `InventoryItem.charges?: { max: number; used: number; resetOn: 'short' | 'long' | 'none' }`
- `MAX_ATTUNED = 3`; `canAttune(c, itemRowId: string): boolean`
- `itemsToRecharge(c, rest: 'short' | 'long'): InventoryItem[]` (used > 0; a long rest includes `short`)
- `regainCharges(c, itemRowId: string, amount: number | null): void` (null = all; never below 0 used; negative ignored)
- `chargesInText(text: string): number | null`

- [ ] **Step 1: Failing tests**

```ts
expect(chargesInText('This wand has 7 charges.')).toBe(7); expect(chargesInText('no uses')).toBeNull()
// used 5 of 7
regainCharges(c, id, 3); expect(item.charges!.used).toBe(2)
regainCharges(c, id, null); expect(item.charges!.used).toBe(0)
expect(itemsToRecharge(c, 'short')).toEqual([]) // item resets on long rest
// three attuned: canAttune(fourth) false; canAttune(one already attuned) true
// a file with four attuned keeps all four
```

- [ ] **Step 2:** `npx vitest run charges` fails.
- [ ] **Step 3: Implement.** Resting only lists the items; the dialog collects regained amounts (blank = all) and calls `regainCharges`.
- [ ] **Step 4: Screens.** Charges editor and `UsesTracker` on item rows; picking a magic item pre-fills max from `ItemInfo.charges`. Blocked attunement shows "Only 3 items can be attuned."; more than 3 shows a warning.
- [ ] **Step 5:** e2e: item with 7 charges, use 5, long rest, type 3, shows 2 used.
- [ ] **Step 6:** Commit "Magic item charges and attunement limit".

### Task 4: Undo level up

**Files:**
- Create: `src/shared/rules/levelUndo.ts`
- Modify: `shared/schema/character.ts`, `shared/rules/levelUp.ts` (`applyLevelUp` records a snapshot), `sheet/TopBar.tsx`
- Test: `tests/unit/levelUndo.test.ts`, `tests/e2e/app.spec.ts`

**Interfaces:**
- Schema: `CharacterFile.levelUndo?: LevelSnapshot[]`, newest last, with `LevelSnapshot = { label: string; hpGain: number; classes: ManualClass[]; maxHp: number | null; proficiencyBonus: number | null; customEffects: CustomEffect[]; spells: SpellEntry[]; abilityScores: Record<Ability, number>; proficiencies: Proficiencies; slotsMax: number[]; levelCount: number }`
- `snapshotBeforeLevelUp(c, label: string, hpGain: number): LevelSnapshot`
- `undoLevelUp(c): CharacterFile | null` (null when there is no snapshot; input unchanged)

- [ ] **Step 1: Failing tests.** Using the cleric fixtures from `sheetCheck.test.ts`: level 4 to 5 then undo gives classes, `maxHp`, features, spells and scores equal to before and `levels` one shorter; an item and note added after the level up survive; `hpCurrent` drops by `hpGain` and stays within 0 and `maxHp`; a used counter on a surviving feature keeps `min(used, max)`; first level of a second class then undo removes that class row; `undoLevelUp(blank)` is null; two level ups undo one at a time.
- [ ] **Step 2:** `npx vitest run levelUndo` fails.
- [ ] **Step 3: Implement.** Snapshots never contain `levelUndo` itself.
- [ ] **Step 4:** "Undo level up" button shown only with a snapshot; confirm text: "Undo {label}? Changes made by hand since then to features, spells, ability scores, proficiencies and spell slots are lost. Inventory, coins, notes and damage stay."
- [ ] **Step 5:** e2e: level up, undo, level shows the old value.
- [ ] **Step 6:** Commit "Undo level up".

### Task 5: Circle of the Land

**Files:**
- Modify: `shared/schema/character.ts`, `shared/rules/spellPrep.ts`, `shared/rules/sheetCheck.ts`, `shared/rules/levelUp.ts`, `shared/rules/levelUndo.ts` (nothing new if `land` sits on `ManualClass`), `tabs/SpellsTab.tsx`
- Test: `tests/unit/land.test.ts`

**Interfaces:**
- `type Land = 'arid' | 'polar' | 'temperate' | 'tropical'`; `ManualClass.land?: Land`
- `alwaysPreparedSpells(sub, spells, land?: Land): AlwaysPrepared`
- `needsLand(sub): boolean`
- `setLand(c, classIndex: number, land: Land, sub: SubclassData, spells: SpellInfo[]): void`

- [ ] **Step 1: Failing tests** with the four tables written as the data has them, including the scan's "TEM PE RATE LAND": temperate gives Misty Step, Shocking Grasp, Sleep at 3 and Lightning Bolt at 5; no land gives nothing; `setLand` from arid to polar removes arid spells it added and adds polar ones up to the Druid level, and leaves a spell the player added by hand. The existing light-domain tests still pass.
- [ ] **Step 2:** `npx vitest run land` fails.
- [ ] **Step 3: Implement.** Match table headings with all spaces removed. Pass `entry.land` from every caller of `alwaysPreparedSpells`.
- [ ] **Step 4:** Spells tab shows "Land (choose after a Long Rest)" when `needsLand`. Remove the "not handled" sentence from README.
- [ ] **Step 5:** Commit "Circle of the Land spells".

### Task 6: Artificer infusions

**Files:**
- Create: `tools/book_import/parsers/infusions.py`, `tools/book_import/tests/test_infusions.py`, `app/src/shared/rules/infusions.ts`, `app/src/main/packList.ts` (`readPackList(folder: string | null, relative: string): unknown[]`, `[]` for a missing or unreadable file; Tasks 7 and 8 use it too; its test covers both cases)
- Modify: `tools/book_import/import_books.py`, `tools/book_import/sections.json` (`tce.infusions: {"first": 21, "last": 24}`), `app/src/main/dataPack.ts`, `main/index.ts`, `preload/index.ts`, `shared/api.ts`, `shared/schema/character.ts`, `tabs/FeaturesTab.tsx`, `tabs/InventoryTab.tsx`
- Test: `app/tests/unit/infusions.test.ts`

**Interfaces:**
- `parse_infusions(lines: list[str]) -> list[dict]` with keys `id, name, minLevel, item, attunement, text`; written to `data-pack/tce/infusions.json`
- `window.api.listInfusions(): Promise<InfusionInfo[]>` (same keys)
- Schema: `CharacterFile.infusions?: { id: string; infusionId: string; name: string; itemRowId: string | null }[]`
- `infusionLimits(c, artificer: ClassData | undefined): { known: number; infused: number }` from columns `Infusions Known` and `Infused Items`
- `setInfused(c, id: string, itemRowId: string | null, limit: number): boolean` (false over the limit, or when the item already holds one)

- [ ] **Step 1: Failing Python test** on literal lines: "BOOTS OF THE WINDING PATH / Prerequisite: 6th-level artificer / Item: A pair of boots (requires attunement) / text" gives minLevel 6, attunement true; "ENHANCED ARCANE Focus" is named "Enhanced Arcane Focus"; the stray line "liOM UNCULUS SERVANTS" starts no entry.
- [ ] **Step 2:** `.venv\Scripts\python -m pytest tools\book_import\tests\test_infusions.py` fails.
- [ ] **Step 3: Implement** the parser (a heading is the line before `Prerequisite:` or `Item:`), reusing `load_lines` and `artificer.title`. Run `.venv\Scripts\python tools\book_import\import_books.py --book tce` from the repo root; read the output file and check each entry against pages 21 to 24.
- [ ] **Step 4: Failing app tests:** limits 6 and 3 for a row with those columns, 0 and 0 without an Artificer; a fourth infused item refused; removing the inventory item frees the infusion.
- [ ] **Step 5: Implement** app side; the section shows only for an Artificer; missing file gives `[]`.
- [ ] **Step 6:** Commit "Artificer infusions".

### Task 7: Conditions and search

**Files:**
- Create: `tools/book_import/parsers/conditions.py`, `tools/book_import/tests/test_conditions.py`, `app/src/shared/rules/search.ts`, `app/src/renderer/src/SearchDialog.tsx`
- Modify: `import_books.py`, `sections.json` (`phb24.conditions: {"first": 360, "last": 376}`), `main/dataPack.ts`, `main/index.ts`, `preload/index.ts`, `shared/api.ts`, `App.tsx`, `sheet/RightColumn.tsx`
- Test: `app/tests/unit/search.test.ts`, `app/tests/e2e/app.spec.ts`

**Interfaces:**
- `parse_conditions(lines: list[str], names: list[str]) -> list[dict]` with `id, name, text`; written to `data-pack/phb24/conditions.json`
- `window.api.listConditions(): Promise<{ id: string; name: string; text: string }[]>`
- `interface SearchDoc { id: string; kind: 'spell' | 'item' | 'feat' | 'feature' | 'condition' | 'monster'; name: string; detail: string; text: string }`
- `searchDocs(docs: SearchDoc[], query: string, limit = 30): SearchDoc[]` (name starts with, then name contains, then text contains; under 2 characters gives `[]`)

- [ ] **Step 1: Failing Python test:** heading "INC A PACITATED [CONDITION]" gives "Incapacitated"; "POISONED [CON DITION]" is found; text stops at the next all-capitals heading. Names come from `coreRules.json` conditions.
- [ ] **Step 2: Implement**, import `--book phb24`, check all 15 entries have text and read them against the glossary pages; fix heading or sidebar bleed in the parser.
- [ ] **Step 3: Failing app test** for `searchDocs` ranking, the 2-character floor and case.
- [ ] **Step 4: Implement** search. Toolbar "Search" and Ctrl+K open the dialog; a result shows its full text as plain text. Monsters appear only when `mergedContent('monster')` returns them. Condition names on the sheet get the rules text as hover text.
- [ ] **Step 5:** e2e: player build search for "goblin" shows no monster result; DM build does; "prone" shows the condition.
- [ ] **Step 6:** Commit "Search and condition rules".

### Task 8: Companions and Wild Shape

**Files:**
- Create: `tools/book_import/make_beasts.py`, `tools/book_import/tests/test_beasts.py`, `app/src/shared/rules/companions.ts`, `app/src/renderer/src/tabs/CompanionsTab.tsx`, `app/src/renderer/src/common/StatBlock.tsx`
- Modify: `import_books.py` (call `make_beasts` after `--book mm`), `main/dataPack.ts`, `main/index.ts`, `preload/index.ts`, `shared/api.ts`, `shared/schema/character.ts`, `sheet/Sheet.tsx`, `dm/EncountersTab.tsx` only if its stat block display moves into `StatBlock`
- Test: `app/tests/unit/companions.test.ts`, `app/tests/e2e/app.spec.ts`

**Interfaces:**
- `beasts(monsters: list[dict]) -> list[dict]`: `creatureType` is "Beast" or starts "Beast (" (swarms excluded); written to `data-pack/beasts/beasts.json` (a name `mergedContent('monster')` does not read, and the players' filter does not exclude)
- `window.api.listBeasts(): Promise<MonsterStats[]>`
- Schema: `CharacterFile.companions?: { id: string; name: string; block: MonsterStats | null; hpMax: number; hpCurrent: number; conditions: string[]; notes: string }[]`; `CharacterFile.knownForms?: MonsterStats[]`
- `companionFrom(beast: MonsterStats): Companion`; `useWildShape(c): boolean` (spends one use of the effect named "Wild Shape"; false when none is left or there is none)

- [ ] **Step 1: Failing tests:** Python filter keeps "Beast" and "Beast (Dinosaur)", drops "Swarm of Tiny Beasts" and "Fiend". App: `companionFrom` takes HP from the block; `useWildShape` with 2 of 2 used returns false and changes nothing.
- [ ] **Step 2: Implement** script and rules; run it; expect about 85 entries.
- [ ] **Step 3: Screen.** Companions tab: add from beast search or by hand, HP damage and heal, conditions, notes, stat block. For Druids: known forms and "Use form", which shows the block and the Wild Shape feature text.
- [ ] **Step 4:** e2e in the player build: add "Cat", damage it, reload the character, HP kept.
- [ ] **Step 5:** Commit "Companions and Wild Shape".

### Task 9: Finish the stage

**Files:**
- Modify: `README.md`, `app/tests/e2e/app.spec.ts`

- [ ] **Step 1:** README section per feature, and `make_beasts` in the import steps.
- [ ] **Step 2:** e2e: a character file with none of the new fields opens, rests and sends to DM.
- [ ] **Step 3:** `npm run typecheck`, `npm test`, `npm run test:e2e`, `.venv\Scripts\python -m pytest tools\book_import\tests` all pass.
- [ ] **Step 4:** `npm run dist` and `npm run dist:player`. Confirm `release-player\win-unpacked\resources\data-pack` has `beasts` and no `mm` or `dmg`. Do not close apps the user has running.
- [ ] **Step 5:** Commit "Stage 1: sheet tools".

## After this stage

Stages 2 to 5 each get a design and plan. Version 1.0 for both apps comes after stage 5.
