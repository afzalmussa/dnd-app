# Stage 2: character creator

Date: 2026-12-04. Status: waiting for approval.

## Intent

Today "New character" opens a blank sheet that has to be filled by hand from the book. Stage 2 adds
a guided creator that builds a legal 2024 character and fills the sheet, at any starting level.

## Goals, non-goals, anti-goals

- Goals: build a level 1 character from the imported 2024 Player's Handbook data; reach a higher
  starting level through the existing level-up screens; leave an ordinary character file.
- Non-goals: rolling dice, creating characters by 2014 rules, shopping with prices, automatic
  higher-level starting gear.
- Anti-goals: a creator that silently grants or drops something the book gives; a second set of
  level-up rules; any change to existing character files.

## Approaches

- **A. Creator for level 1, then the existing level-up wizard repeats. Picked.** Reuses tested
  rules. A level 10 character means nine rounds of level-up screens.
- B. Choose everything for the target level at once. Fewer clicks, but a second set of level rules
  to keep in step.
- C. Pickers on the blank sheet only. Smallest, but guides nobody.

## 1. Where it starts

"New character" in the Characters list opens the creator. A second button, "Blank sheet", keeps
today's behaviour. Both builds have both. Closing the creator before the last step saves nothing.

## 2. Steps

| Step | Player does | App fills |
|---|---|---|
| 1 Class and level | name, player, class, starting level (1 to 20) | hit die, saving throws, armour, weapon and tool training, level 1 features |
| 2 Background | pick; +2/+1 or +1/+1/+1 among its three abilities; any tool or spell-list choice | skills, tool, Origin feat |
| 3 Species | pick; size, lineage or ancestry, and other species choices; two languages besides Common | speed, size, languages, senses, resistances, species traits |
| 4 Ability scores | standard array (15, 14, 13, 12, 10, 8), point buy (27 points, scores 8 to 15), or six totals rolled at the table and typed (3 to 18) | final scores with background increases, maximum 20 |
| 5 Class choices | class skills, Expertise, Weapon Mastery, Fighting Style, Divine or Primal Order; Eldritch Invocations typed as text (the list is not imported) | the matching proficiencies, feats and notes |
| 6 Spells | cantrips and prepared spells for the class; spells from Magic Initiate | spell list, spellcasting ability, slots; species and feat spells marked always prepared |
| 7 Equipment | each Choose A/B(/C) from class and background, or the gold | inventory rows, coins, attack rows for weapons, Armor Class from worn armour and shield |
| 8 Review | check, go back, Create | saved character |

- Level 1 hit points are the full hit die plus Constitution, plus anything a trait or feat adds.
- A skill granted twice is not counted twice: the step says so and asks for another.
- Species and feat features that arrive at a later level (for example Draconic Flight at 5, lineage
  spells at 3 and 5) are added when that level is reached, in the creator or in later level ups.
- Later species features apply only to characters made with the creator; others are unchanged.
- Every grant the app cannot apply itself is shown as text on the Review step and stored as a
  feature, so the player can see it.

## 3. Higher starting level

After Create, if the starting level is above 1, the level-up wizard opens with "Level 2 of 5" and
repeats until the target. The character is saved after each level, so stopping part way leaves a
valid character that can be levelled later. Undo level up works as usual. Another class may be
picked at any of these levels (multiclassing, as today). Extra starting gold or magic items for a
higher level are typed in by hand.

## 4. Book data repairs

The creator reads names and choices from the import, so the importer is fixed first:

- Garbled names (for example "Ore" for Orc, "M~rr.h:mt." for Merchant, "A Lert" for Alert).
- Species traits that picked up text from the next page or a table.
- The Elf, Gnome and Tiefling lineage tables, the Dragonborn ancestry table and the Goliath giant
  ancestry options, as structured choices.
- Starting equipment text turned into item lists. An item that matches nothing in the item list is
  added by name only.
- Missing or cut-off level 1 class feature names (for example Druid "Primal Order").

A test lists every species, background, class and Origin feat and fails if a name or a choice is
missing.

The two Bigby's backgrounds are 2014 style. They appear marked "legacy" and follow the 2024 rule for
older backgrounds: free +2/+1 or +1/+1/+1 and an Origin feat of the player's choice.

## 5. Housekeeping

The book-importer tests run from the project root without setting `PYTHONPATH`.

## Done when

- A level 1 character of each of the 12 classes can be created in the built app with no hand
  editing needed for anything the book gives, apart from choices the design records as text.
- A level 5 character can be created.
- Unit tests cover the creation rules; an end-to-end test covers one martial class, one spellcaster
  and one higher starting level.
- Existing character files are unchanged.

## Left to the builder

Layout within the existing style, field names, order of work, wording.
