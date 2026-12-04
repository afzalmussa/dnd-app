# Stage 2: Character Creator Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A guided creator that builds a 2024 character at any starting level and fills the sheet.

**Architecture:** The importer is repaired first so species, backgrounds, feats and equipment are trustworthy. Pure rules under `app/src/shared/rules/creator/` build the level 1 character, using the existing `planLevelUp` / `applyLevelUp` for the class's level 1. A wizard collects the choices; higher starting levels repeat the existing level-up wizard.

**Tech Stack:** Electron, React, TypeScript, Vitest, Playwright; Python importer (pytest).

**Spec:** `docs/superpowers/specs/2026-12-04-stage-2-character-creator-design.md`

## Global Constraints

- 2024 rules only. 2014-style content appears only marked "legacy".
- Nothing rolls or picks a random result. Rolled ability scores are typed.
- No new npm or pip packages.
- New character fields are optional; existing character files open and level up unchanged.
- Players' build ships no monster data except beast stat blocks.
- Never commit data-pack/, PDFs/, ocr-cache/, reports/, .superpowers/. No book prose in tracked files; names and table values in `sections.json` are fine.
- Keep each file's line endings. Version stays 0.2.0.
- Never read, change or delete files under %APPDATA% or F:\DND. Never close the user's programs.
- No names from anyone's sample character sheets; make up test names.
- Every task ends with `npm run typecheck` and `npm test` passing (in `app/`), and `npm run test:e2e` where e2e changes.

## Review Focus

- Changing class, background or species after later steps are filled: picks that no longer apply are dropped, never applied.
- The same skill, tool, language or spell granted twice: counted once, and the player is asked for another.
- A data pack missing `species.json` or `backgrounds.json`: the creator says so; "Blank sheet" still works.
- Typed rolls of 2, 19 or blank, and point buy over 27: Next is blocked with the reason.
- Constitution raised by the background or a level-up feat: level 1 hit points use the final score.

Paths below are relative to `app/src` unless they start with `tools/` or `app/`.

---

### Task 1: Repair names in the imported data; tidy pytest

**Files:**
- Modify: `tools/book_import/sections.json`, `tools/book_import/text_clean.py`, `tools/book_import/import_books.py`, `tools/book_import/parsers/origins.py`, `tools/book_import/parsers/backgrounds.py`, `tools/book_import/parsers/classes.py`
- Create: `tools/book_import/tests/conftest.py` (puts `tools/book_import` on `sys.path`), `tools/book_import/tests/test_origin_data.py`

**Interfaces:**
- Species, background and feat ids are built from the repaired name (`species.orc.phb24`, `feat.alert.phb24`); every `originFeatId` matches a feat id. Item ids do not change (existing inventories store them); only item names are repaired.

- [ ] **Step 1: Failing test** over `data-pack/phb24` (skipped when absent): species names equal `Aasimar, Dragonborn, Dwarf, Elf, Gnome, Goliath, Halfling, Human, Orc, Tiefling`; background names equal `Acolyte, Artisan, Charlatan, Criminal, Entertainer, Farmer, Guard, Guide, Hermit, Merchant, Noble, Sage, Sailor, Scribe, Soldier, Wayfarer`; Origin feat names equal `Alert, Crafter, Healer, Lucky, Magic Initiate, Musician, Savage Attacker, Skilled, Tavern Brawler, Tough`; every `originFeatId` resolves; every feat and item name consists of dictionary words or is in an allow list; Druid level 1 features include `Primal Order`; class `armorTraining` and `toolProficiencies` contain no stray quote marks or split words.
- [ ] **Step 2:** `.venv\Scripts\python -m pytest tools\book_import\tests` (no `PYTHONPATH`) fails only in the new test.
- [ ] **Step 3: Implement** with `name_repairs` entries and the smallest parser changes; re-run `import_books.py --book phb24`, then check the report for new flags.
- [ ] **Step 4:** All Python and app tests pass (spell ids unchanged: assert count and a sample id).
- [ ] **Step 5:** Commit "Repair imported names for the creator".

### Task 2: Species traits and choices

**Files:**
- Modify: `tools/book_import/parsers/origins.py`, `tools/book_import/sections.json` (`phb24.species_choices`, `phb24.species_levels`), `main/dataPack.ts`, `main/index.ts`, `preload/index.ts`, `shared/api.ts`
- Create: `tools/book_import/tests/test_species.py`

**Interfaces:**
- `window.api.listSpecies(): Promise<SpeciesInfo[]>`, `window.api.listBackgrounds(): Promise<BackgroundInfo[]>` (`[]` when the file is missing; use `packList.ts` / `mergedContent`)
```ts
interface SpeciesInfo { id: string; name: string; legacy: boolean; creatureType: string; sizeOptions: ('Small' | 'Medium')[]; speedFeet: number
  traits: { id: string; name: string; level: number; text: string }[]; choices: SpeciesChoice[] }
interface SpeciesChoice { id: string; prompt: string; options: SpeciesOption[] }
interface SpeciesOption { id: string; name: string; text: string; speedFeet?: number; darkvisionFeet?: number; resistance?: string
  spells?: { level: number; name: string }[] }   // level = character level that grants it
interface BackgroundInfo { id: string; name: string; legacy: boolean; abilityOptions: Ability[]; originFeatId: string | null; originFeatChoice: string | null; grantedFeat?: string
  skillProficiencies: string[]; toolProficiency: string | null; equipment: string }
```

- [ ] **Step 1: Failing tests:** on the imported file: choices exist for Dragonborn (10 ancestors, each with a resistance), Elf (3 lineages), Gnome (2), Goliath (6 giant ancestries), Tiefling (3 legacies); every listed spell name matches an imported spell; trait levels are 5 for Draconic Flight and Large Form, 3 for Celestial Revelation; Heavenly Wings, Inner Radiance and Necrotic Shroud are not separate traits; no trait text contains a line of two or more all-capital words (table or next-species bleed).
- [ ] **Step 2:** Run, see failures.
- [ ] **Step 3: Implement.** Table values come from `species_choices` in `sections.json`, transcribed from pages 185 to 197 and checked against the page images; option `text` comes from the import where readable, else a one-line statement of the table values.
- [ ] **Step 4:** Tests pass; read each species' trait text once against the pages.
- [ ] **Step 5:** Commit "Species traits and choices".

### Task 3: Starting equipment

**Files:**
- Create: `shared/rules/creator/equipment.ts`, `app/tests/unit/creatorEquipment.test.ts`
- Modify: `tools/book_import/parsers/backgrounds.py`, `tools/book_import/parsers/classes.py` (repair scan errors such as `SO GP`, `lSOGP`, `ll GP`, `A orB`)

**Interfaces:**
```ts
interface EquipmentOption { label: string; items: { name: string; quantity: number; item: ItemInfo | null }[]; gp: number }
parseEquipment(text: string, items: ItemInfo[]): EquipmentOption[]
applyEquipment(c: CharacterFile, option: EquipmentOption, toolChoice?: string): void
armorClassFrom(c: CharacterFile, items: ItemInfo[]): number | null   // null when no armour or shield and no Unarmored Defense
```
`applyEquipment` adds inventory rows, GP, and one `Attack` per weapon (Dexterity for ranged, the higher of Strength and Dexterity for Finesse; proficient according to `c.proficiencies.weapons`; mastery filled). Armour and shield rows are `equipped`; the result of `armorClassFrom` goes into `manualValues.armorClass`.

- [ ] **Step 1: Failing tests** with the literal strings: Fighter gives three options, C = 155 GP and no items; Wizard A gives 2 Daggers (quantity 2), 5 GP; "Clothes" written "Traveler's Clothes" matches item "Clothes, Traveler's"; "20 Arrows" and an unknown "Book (prayers)" keep their name; "(same as above)" is replaced by `toolChoice`. AC: Chain Mail + Shield = 18; Leather + Dex 3 = 14; Barbarian unarmoured Dex 2 Con 3 = 15; Monk Dex 3 Wis 2 = 15; plain character = null.
- [ ] **Step 2:** `npx vitest run creatorEquipment` fails.
- [ ] **Step 3: Implement.** Plus one data test (skipped without data pack): every class and PHB background parses to at least two options with nonzero GP in the last.
- [ ] **Step 4:** Pass; list unmatched item names in the report file and add aliases for any that are in the item list.
- [ ] **Step 5:** Commit "Starting equipment".

### Task 4: Ability scores

**Files:**
- Create: `shared/rules/creator/abilityScores.ts`, `app/tests/unit/creatorAbilities.test.ts`

**Interfaces:**
```ts
type ScoreMethod = 'standard' | 'pointBuy' | 'rolled'
const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8]; const POINT_BUDGET = 27
const POINT_COST: Record<number, number>   // 8:0 9:1 10:2 11:3 12:4 13:5 14:7 15:9
pointsSpent(scores: Record<Ability, number>): number
scoreProblems(method: ScoreMethod, scores: Partial<Record<Ability, number>>, rolls?: number[]): string[]
withIncreases(base: Record<Ability, number>, inc: Partial<Record<Ability, number>>): Record<Ability, number>   // cap 20
increaseProblems(inc: Partial<Record<Ability, number>>, allowed: Ability[]): string[]   // allowed empty = any (legacy background)
```

- [ ] **Step 1: Failing tests:** array used once each; 15,15,15,8,8,8 costs 27 and passes, one more point fails; typed rolls must be six whole numbers 3 to 18, each assigned once; increases accept +2/+1 on two different allowed abilities or +1/+1/+1, reject +2/+2, +3, and an ability outside the list.
- [ ] **Step 2:** `npx vitest run creatorAbilities` fails.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Pass.
- [ ] **Step 5:** Commit "Creator ability scores".

### Task 5: Build the level 1 character

**Files:**
- Create: `shared/rules/creator/build.ts`, `app/tests/unit/creatorBuild.test.ts`
- Modify: `shared/schema/character.ts`, `shared/rules/levelUp.ts` (`ClassData` gains `savingThrows`, `skillChoices`, `weaponProficiencies`, `armorTraining`, `toolProficiencies`, `startingEquipment` as the data has them)

**Interfaces:**
- Consumes: Tasks 2 to 4.
```ts
interface CreatorData extends RulesData { species: SpeciesInfo[]; backgrounds: BackgroundInfo[]; items: ItemInfo[] }
interface CreatorChoices {
  name: string; player: string; classId: string; targetLevel: number
  backgroundId: string; increases: Partial<Record<Ability, number>>; backgroundTool: string
  speciesId: string; size: string; speciesPicks: Record<string, string>; languages: string[]   // two, besides Common
  method: ScoreMethod; scores: Record<Ability, number>
  skills: string[]; speciesSkills: string[]; classTools: string[]
  picks: Record<string, string[]>; notes: Record<string, string>      // requirement id -> choice
  equipment: { class: string; background: string }                    // option labels
}
emptyChoices(): CreatorChoices
pruneChoices(choices: CreatorChoices, data: CreatorData): CreatorChoices   // drops picks that no longer apply
creatorRequirements(choices: CreatorChoices, data: CreatorData): CreatorRequirement[]
creationProblems(choices: CreatorChoices, data: CreatorData): string[]      // empty = ready
createCharacter(choices: CreatorChoices, data: CreatorData): { character: CharacterFile; notes: string[] }
type CreatorRequirement = { id: string; step: 'species' | 'skills' | 'class' | 'spells'; prompt: string; count: number; options: { id: string; label: string; detail?: string }[] } | { id: string; step: 'class'; prompt: string; count: 0; options: [] }   // count 0 = typed note
```
- Schema: `CharacterFile.creator?: { speciesChoices: Record<string, string> }` marks a creator-made character.

`createCharacter`: start from `createBlankCharacter()` with `manualValues.classes = []`, set scores with increases first, then run `planLevelUp` and `applyLevelUp` for level 1, then set level 1 hit points to hit die + Constitution modifier and remove the level 1 `levelUndo` entry; record the level with `hp.method: 'max'`. Set `spellcasting.ability` from the class. Add saving throws, skills, tools, armour, weapons, languages, species speed, size, darkvision (senses), resistances, species traits of level 1 as `trait` effects, species spells as always prepared, then equipment (Task 3).

- [ ] **Step 1: Failing tests** with a small literal data set (one martial class, one caster, one species with a choice, one background): a Fighter has HP 10 + Con mod, 2 saving throws, no `levelUndo`, `levels` of length 1; background +2 Con raises HP; a skill in both background and class choice is a problem naming the skill; changing the class drops old class skills and spell picks in `pruneChoices`; a Dragonborn ancestry adds that resistance; Common is always in languages once; the result survives `normalizeCharacter` unchanged.
- [ ] **Step 2:** `npx vitest run creatorBuild` fails.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Pass.
- [ ] **Step 5:** Commit "Build a level 1 character".

### Task 6: Feats, class choices and spells

**Files:**
- Create: `shared/rules/creator/grants.ts`, `app/tests/unit/creatorGrants.test.ts`
- Modify: `shared/rules/creator/build.ts`, `shared/schema/character.ts` (`creator.perLevelHp?: { name: string; hp: number }[]`)

**Interfaces:**
- Consumes: `CreatorRequirement`, `CreatorChoices` from Task 5.
- `featRequirements(featName: string, listName: string | null, data): CreatorRequirement[]`, `applyFeat(c, featName, picks, data): void`
- `classChoiceRequirements(cls, data): CreatorRequirement[]`, `applyClassChoices(c, cls, picks, data): void`

Grants the app applies (all others stay as feature text):

| Source | Applies |
|---|---|
| Magic Initiate | list Cleric, Druid or Wizard (fixed when the background names it): 2 cantrips, 1 level 1 spell, always prepared |
| Skilled | 3 skills or tools |
| Crafter / Musician | 3 artisan's tools / 3 instruments |
| Tough, Dwarven Toughness | hit points now, and `perLevelHp` of 2 / 1 |
| Alert | initiative bonus equal to proficiency bonus, as a modifier |
| Human | Skillful: 1 skill; Versatile: 1 Origin feat (with its own choices) |
| Elf Keen Senses | Insight, Perception or Survival |
| Legacy background | any Origin feat; its `grantedFeat` shown as text |
| Fighting Style | pick a Fighting Style feat; Defense adds +1 AC |
| Divine Order | Protector: Martial weapons, Heavy armour. Thaumaturge: 1 extra cantrip |
| Primal Order | Warden: Martial weapons, Medium armour. Magician: 1 extra cantrip |
| Expertise, Weapon Mastery, cantrips, prepared spells | from `planLevelUp` requirements |
| Wizard | spellbook of 6 level 1 spells, of which the table's number are prepared |
| Eldritch Invocations and other written choices | typed note |

- [ ] **Step 1: Failing tests:** one per table row, plus: a spell already granted by species is not offered again by Magic Initiate; Expertise options are the skills chosen in this creator run.
- [ ] **Step 2:** `npx vitest run creatorGrants` fails.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Pass; then a data test (skipped without data pack) creating each of the 12 classes with the first valid choice for every requirement: no problems, no spell requirement with fewer options than its count.
- [ ] **Step 5:** Commit "Creator feats, class choices and spells".

### Task 7: Species and feat grants at later levels

**Files:**
- Modify: `shared/rules/levelUp.ts`, `shared/rules/levelUndo.ts` only if a restored field is missing, `levelup/LevelUpWizard.tsx` (`useRulesData` gains species; in `renderer/src/rulesData.ts`)
- Create: `app/tests/unit/creatorLater.test.ts`

**Interfaces:**
- `RulesData.species?: SpeciesInfo[]`. `applyLevelUp` adds, only when `character.creator` is set: species traits whose `level` equals the new total level, chosen species-option spells for that level (always prepared), and `perLevelHp`.

- [ ] **Step 1: Failing tests:** a creator Dragonborn gains Draconic Flight at total level 5, also when level 5 is reached by multiclassing; a High Elf option spell appears at 3; Tough adds 2 per level and undo removes it with the level; a character without `creator` levels exactly as before.
- [ ] **Step 2:** `npx vitest run creatorLater` fails.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Pass, with the existing level-up tests.
- [ ] **Step 5:** Commit "Later species grants".

### Task 8: Creator screens

**Files:**
- Create: `renderer/src/creator/CreatorWizard.tsx` (and step files in the same folder if it passes about 350 lines); move `PickList` from `levelup/LevelUpWizard.tsx` to `renderer/src/common/PickList.tsx`
- Modify: `renderer/src/CharacterPicker.tsx`, `renderer/src/App.tsx`, `renderer/src/styles.css`, `app/tests/e2e/app.spec.ts`

**Interfaces:**
- Consumes: `emptyChoices`, `pruneChoices`, `creatorRequirements`, `creationProblems`, `createCharacter`.
- `CharacterPicker` gains `onBlank`; "New character" opens the creator, "Blank sheet" is today's `createNew`. `<CreatorWizard onCancel() onDone(character, targetLevel) />`.

Steps as in spec section 2. Next is blocked while the current step has problems, and the problems are listed. Closing saves nothing and returns to the character list; ask first if anything was chosen.

- [ ] **Step 1: Failing e2e:** player build: create a Fighter at level 1 (check HP, AC, an attack row, background skills on the sheet); create a Wizard (check spells and slots); cancel half way leaves the list unchanged. Existing tests switch to "Blank sheet".
- [ ] **Step 2:** `npm run test:e2e` fails on the new tests.
- [ ] **Step 3: Implement.** Missing species or backgrounds data shows a message naming the import command.
- [ ] **Step 4:** All e2e pass; look at each step in a screenshot at the default window size.
- [ ] **Step 5:** Commit "Character creator screens".

### Task 9: Higher starting level

**Files:**
- Modify: `renderer/src/App.tsx`, `renderer/src/sheet/Sheet.tsx`, `renderer/src/sheet/TopBar.tsx`, `renderer/src/levelup/LevelUpWizard.tsx`, `app/tests/e2e/app.spec.ts`

**Interfaces:**
- `LevelUpWizard` gains `target?: number`: title "Level N of target"; after Apply it moves to the next level; closing ends the run. The class of the previous level is preselected.

- [ ] **Step 1: Failing e2e:** create a level 5 Fighter: four rounds, subclass at 3, feat or increase at 4, sheet shows level 5; closing after one round leaves a saved level 2 character.
- [ ] **Step 2:** Fails.
- [ ] **Step 3: Implement.** Opening another character ends the run.
- [ ] **Step 4:** Pass.
- [ ] **Step 5:** Commit "Start at a higher level".

### Task 10: Finish the stage

**Files:**
- Modify: `README.md`, roadmap status in `docs/superpowers/specs/2026-12-04-roadmap-and-sheet-tools-design.md` if it tracks status

- [ ] **Step 1:** README: the creator, what it records as text only, and re-import command.
- [ ] **Step 2:** `npm run typecheck`, `npm test`, `npm run test:e2e`, `.venv\Scripts\python -m pytest tools\book_import\tests`.
- [ ] **Step 3:** `npm run dist` and `npm run dist:player`; players' data pack has `phb24/species.json` and no `mm` or `dmg`.
- [ ] **Step 4:** Commit "Stage 2: character creator".
