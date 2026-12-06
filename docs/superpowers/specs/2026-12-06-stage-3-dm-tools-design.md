# Stage 3: DM tools

Date: 2026-12-06. Status: built without approval; for review. The user was asleep and asked us to
carry on; every decision they did not make is listed under "Calls made without the user".

## Intent

The DM preps a session in DMs Toolbox and runs it from there: how hard a fight is, fights prepared in
advance, legendary and recharge abilities that track themselves, their own monsters, tables they roll
on with real dice, one button that sets a scene, and the in-game date and weather. Each feature is the
smallest version that does the job at the table and reuses what exists.

Features (numbers from the original list): 14 difficulty, 15 saved encounters, 16 legendary and
recharge tracking, 17 homebrew monsters, 18 random tables, 20 one-click scene, 21 calendar and weather.

## Goals, non-goals, anti-goals

- Goals: the seven features above, in the DM build.
- Non-goals: lair actions on initiative count 20 (the 2024 Monster Manual has none; see calls), a
  2024 DMG importer (no 2024 DMG on this PC), shipped table content (loot, names), weather generation,
  moon phases, weekdays, holidays, a scene playlist with several songs, editing a monster's stat block
  from the Encounters screen.
- Anti-goals: anything that rolls or picks a random result; DM prep reaching the players' build;
  damaging character files, campaign.json, homebrew files or remembered encounters from before.

## What exists (read before designing)

- `shared/rules/encounter.ts` + `dm/EncountersTab.tsx`: one live fight per campaign in
  `localStorage` (`campaignKey('encounter')`), party rows read from the DM folder every 5 s, enemies
  from `listMonsters()` (= `mergedContent('monster')`: book monsters plus homebrew). Total XP is shown;
  difficulty is not.
- Monster data (2024 MM, 504 entries): `sections.{traits,actions,bonusActions,reactions,legendaryActions}`.
  Use counts are in entry names: `(Recharge 5–6)` (108), `(Recharge 6)` (19), `(3/Day)` (69),
  `(3/Day, or 4/Day in Lair)` (34), `(Recharge after a Short or Long Rest)` (1). Legendary uses are in
  an unnamed first entry: `Legendary Action Uses: 3 (4 in Lair).` (44 monsters).
- Content editor: corrections and homebrew for eight kinds in the content folder; `monster` is edited
  as raw JSON. Hidden in the players' build. Saving with an empty id makes `monster.<slug>.user`.
- Campaign clock: `campaign.json` in the save folder, `{ gameMinutes }` only. The DM moves it in the
  DM view; players' apps copy it into the sheet (`CampaignSync`) and show `Day N, hh:mm` on the
  Features tab. `setCampaign` rewrites the whole file.
- Sound: `soundEngine` (loops by id, `toggleLoop`, `stopAll`) and `musicEngine` (`play(track, list)`),
  both outside React. Saved music links live in `localStorage` `musicLinks`; folder songs come from
  `listMusic()`.
- Wiki: `WikiView` reads its session from `campaignKey('wiki.session')` when it mounts; `saveWikiNow`
  shows the module-level hook pattern.
- Data pack: `dmg/` holds only magic items. The 2014 DMG's XP thresholds and encounter multipliers
  are on PDF pages 84–85 (text layer is noisy: "1 50", "1 ,400").
- Backups zip the save, content and notes folders.

## Design

### Where DM prep is kept

Saved encounters, random tables and scenes go in one file per campaign:
`<userData>/dm-prep/<campaignId>.json`, shape `{ encounters: [], tables: [], scenes: [] }`. Main
process reads and writes it (atomic write: `.tmp` then rename). The players' build has no handler
(returns an empty prep and refuses to save). Backups add it as `dm-prep/<campaignId>.json`. A file
that cannot be parsed is renamed `<campaignId>.damaged-<time>.json` before an empty prep is returned,
so the next save cannot overwrite it.

### 14. Difficulty

- The importer reads the 2014 DMG into `data-pack/dmg/encounter-xp.json`:
  `{ ruleset: "2014", bands: ["Easy","Medium","Hard","Deadly"], levels: number[20][4],
  multipliers: { minMonsters: number; x: number }[], partyEdges: { below: number; above: number } }`
  (`partyEdges`: the multipliers the party-size paragraph adds beyond each end of the table). No
  numbers are typed into tracked code. A 2024 file would have its own bands and `multipliers: null`;
  the app reads either.
- Rule: party threshold per band = sum over characters of `levels[level-1][band]`. Adjusted XP =
  total enemy XP × multiplier for the number of enemies with XP > 0, moved one step up the ladder
  `[below, ...table, above]` for a party under 3 and one down for 6 or more. Rating = the highest band
  whose party threshold ≤ adjusted XP, or "below Easy". With `multipliers: null`, adjusted = total.
- Shown in the Encounters bar beside Total XP: `Hard · adjusted 1,000 XP (Hard 825, Deadly 1,400)`
  with a note "2014 DMG numbers (the 2024 DMG is not imported)". Party = PC rows whose sheet is in the
  DM folder (level from the sheet); PCs without a sheet are left out and named. No file: "Run the DMG
  import for difficulty (README)". Saved encounters show their rating for the current party.

### 15. Saved encounters

- The Encounters screen gets three sub-tabs: **Fight** (today's screen), **Prepared** (saved fights and
  scenes), **Tables**.
- Fight: **Save fight…** asks a name and stores the enemies only (hit points full, no initiative, uses
  reset; conditions and notes kept). Same name asks to replace.
- Prepared: each saved fight shows its enemies (`Goblin ×4, Bugbear`), total XP and rating, with
  **Load** and **Delete**. Load replaces the enemies of the current fight (asks first if it has any),
  keeps the party with initiative cleared, round 1.

### 16. Legendary, per-day and recharge tracking

- Read from the stat block, no new data: legendary uses (and the lair number), `N/Day` (and
  `M/Day in Lair`), `Recharge X–Y` / `Recharge X` / `Recharge after a Short or Long Rest`.
- Each enemy row gets an **In lair** box when its block mentions a lair, and a uses line:
  `Legendary ●●○` · `Legendary Resistance ●●○` · `Fire Breath: ready`. Clicking a dot spends or
  returns a use; clicking a recharge ability marks it spent.
- When Next turn reaches a creature, its legendary uses refill (2024 rule: at the start of its turn).
- On that creature's turn each spent `Recharge X–Y` ability shows "roll d6: recharges on 5–6" with
  **Recharged** (the DM rolls). "After a Short or Long Rest" abilities only come back by hand.
- New combatant fields are optional (`inLair?`, `used?`, `spent?`); remembered fights open unchanged.

### 17. Homebrew monsters

- The content editor's Monsters get a form instead of raw JSON: name, size, type, alignment, AC (and
  note), HP average and dice, speed, initiative bonus, the six scores (modifier worked out) and saves,
  skills, resistances, vulnerabilities, immunities, senses, languages, CR, XP, PB, legendary uses (and
  in lair), and a list of entries (name, text) under each of the five sections. **Edit as JSON** stays
  as a switch for anything the form lacks.
- **Copy as new** (every kind): clears the id, adds " (copy)" to the name, marks it homebrew. That is
  "clone and tweak": pick a book monster, Copy as new, change it, Save.
- Homebrew monsters appear in Add enemy with a `homebrew` chip and work with 14 and 16 (a recharge or
  per-day count is written in the entry name, as the book does; the form says so).

### 18. Random tables

- A table is a name and its text, one row per line, typed or pasted:
  `1-3 A pouch with 2d6 gp` / `01–05: Rusty key` / `00 Dragon egg` (00 = 100) / or no numbers at all
  (rows are numbered 1, 2, 3…). The die is worked out: `d6`, `d20`, `d100`, or `2–12` for a 2d6 table.
  Gaps, overlaps and mixed numbered/unnumbered lines are listed under the table and block nothing.
- Tables sub-tab: list of tables (new, rename, delete, edit text), the chosen table shown in full, and
  **Rolled:** a number box. Typing the number rolled at the table highlights and scrolls to that row; a
  number with no row says so. **Set as weather** puts the row's text on the campaign weather.
- Loot, NPC names, shops and wild encounters are all tables. The app ships none (no book prose).

### 20. One-click scene

- A scene: name, a wiki page (optional), a music track (optional; a saved link or a folder song),
  ambience loops (any number of the sound board's loops), a saved encounter (optional).
- Prepared sub-tab: scenes with **Start**, **Edit**, **Delete**. Start: stops other loops, starts the
  scene's loops and music, loads the encounter (asks first if the current fight has enemies), and opens
  the page in a new wiki tab. The main window then shows the wiki; if the wiki is popped out the page
  opens there and the main window stays on Encounters. A part that cannot be found (page deleted,
  sound missing) is skipped and named in one message; the rest still starts.

### 21. Calendar and weather

- `campaign.json` gains optional `calendar` and `weather`. Calendar: months (`name`, `days`) and the
  date of Day 1 (`year`, `month`, `day`). Set in the DM view under the clock: a months box, one month
  per line (`Hammer 30`), and the start date. No calendar: the clock shows `Day N, hh:mm` as now.
- With a calendar the clock reads `3 Mirtul 1492, 09:30 (Day 12)`. Intercalary days (festivals) are
  months of 1 day.
- Weather is text the DM types in the DM view (or sets from a table row). Shown under the clock in
  the DM view and on the players' Features tab next to the date. It does not change by itself.
- `setCampaign` takes a partial change and keeps the other fields, so moving the clock never drops the
  calendar. A players' app reads the new fields; an older players' app ignores them.

## Calls made without the user

| Call | Cost if wrong |
|---|---|
| Difficulty numbers come from a new DMG import into the git-ignored data pack, not typed into code. | Needs one importer run on the DM's PC; if the OCR of that table fails, difficulty is missing until fixed by hand in the report. |
| 2014 rules for difficulty: multipliers by monster count and party size; every enemy with XP counts, defeated or not. | A DM who ignores weak minions (allowed by the 2014 DMG) sees a harder rating. |
| No separate lair actions: the 2024 MM folds lair into "in Lair" use counts, which the In lair box covers. | 2014-style homebrew lair actions are tracked by hand (as a per-round note). |
| Legendary uses refill when Next turn reaches the creature. | If the DM skips turns by removing creatures, a refill can be missed; dots are clickable. |
| DM prep is a file in the app's data folder per campaign, not `localStorage` and not the notes vault. | Not shared between PCs unless copied; it is in the backups. |
| Random tables ship empty; the DM pastes their own. | More typing at first; the DMG's tables would need an importer later. |
| Weather is typed or set from a table, never generated. | No "weather of the day" button. |
| Scenes have one music track (a folder song plays the rest of its folder, as today). | A specific playlist needs a music folder. |
| Encounters screen gets sub-tabs instead of new toolbar buttons. | One more click to reach tables mid-fight. |
| Calendar has no weekdays, moons or named holidays; festivals are 1-day months. | Some Realms dates read oddly ("1 Midwinter 1492"). |
| Copy as new is offered for every kind in the content editor, not monsters only. | None expected; it is one button. |
| The monster form keeps the existing JSON shape; `Legendary Action Uses: N (M in Lair).` is written as the unnamed first legendary entry, like the import. | A DM editing that line by hand in JSON can break tracking; the form avoids it. |

## Done when

- Each feature above works in the DM build, with unit tests for its rules and an end-to-end test for
  its main path (`--grep-invert YouTube`).
- The players' build has no prep, tables, scenes, difficulty or monster form (and no `mm/**`,
  `dmg/**`); it shows the date and weather.
- Remembered fights, campaign.json and homebrew files from before open unchanged.
- No control rolls or picks a result.

## Left to the builder

Layout within the existing style, wording, order of fields in the forms.
