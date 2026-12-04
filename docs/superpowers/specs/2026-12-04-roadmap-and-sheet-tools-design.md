# Feature roadmap, and stage 1: sheet tools

Date: 2026-12-04. Status: waiting for approval.

## Intent

The group plays at one table, on the same Wi-Fi, and rolls real dice. They picked 23 additions
(numbers below are from the list they chose from). The app should save lookups and bookkeeping at
the table without ever rolling for anyone.

## Goals, non-goals, anti-goals

- Goals: the 23 chosen features, built in stages that are each usable on their own.
- Non-goals: dice rolling in the app, XP tracking (12), click-to-roll (2), internet play, accounts.
- Anti-goals: anything that rolls or picks a random result for a player or the DM; the players'
  build gaining DM secrets; an update that damages existing character files.

## Roadmap

| Stage | Features |
|---|---|
| 1. Sheet tools | 3 to 9, and removing the app's dice |
| 2. Character creator | 1 |
| 3. DM tools | 14 difficulty, 15 saved encounters, 16 legendary and recharge tracking, 17 homebrew monsters, 18 random tables, 20 scenes, 21 calendar and weather |
| 4. Live table | 10 party loot, 11 DM sends to sheets, 13 quests and NPCs, 19 player screen, 22 battle map, 23 templates, 25 world map |
| 5. Player tokens | 24 |

Stages 2 to 5 each get their own design before they are built.

When all five stages are done, both DMs Toolbox and Heroes Toolbox are released as version 1.0.

Decided for stages 4 and 5: the DM app hosts on the local network and Heroes Toolbox connects with
a join code. Only revealed information is sent to players.

## Approaches (live connection)

- **A. DM app hosts, Heroes Toolbox connects. Picked.** Near-instant, writes straight to the
  character in the players' app, no new library, needs one Windows firewall approval.
- B. DM app serves a web page. Works on phones, but needs a second set of screens and cannot easily
  put items into a character file.
- C. Google Drive only. Least work, too slow for player-moved tokens.

Known limits for later stages: the DMG on this PC is the 2014 printing, so encounter difficulty (14)
uses 2014 numbers unless the 2024 book is imported. Random tables (18) show the table and take the
number rolled at the table.

# Stage 1: sheet tools

No new libraries. Everything is added to the screens that exist. New character fields are optional,
so old files open unchanged.

## 0. Remove the app's dice

- Delete the roll log, advantage switch, crit button and every roll button. Modifiers and damage
  stay on screen as plain numbers.
- Where a roll changes the sheet, the player types the die result: spending a Hit Die (app adds
  Constitution), level-up hit points (type the roll or take the average).
- Death saves: buttons Success, Failure, Natural 20, Natural 1.
- Remove dice code that nothing uses afterwards. Music shuffle stays random.

## 3. Search

- One search box in the toolbar (Ctrl+K) over spells, items, feats, class and subclass features and
  conditions. A result opens its full text. In the DM build it also finds monsters.
- Condition names on the sheet show their rules text on hover. This needs the book importer to read
  the conditions from the PHB Rules Glossary.
- Each build searches only the data it ships.

## 4. Magic item charges and attunement

- An inventory item can have: charges (maximum and used), and when they return (short rest, long
  rest, or by hand). On a rest the app asks how many were regained and the player types it.
  Blank means all.
- At most 3 attuned items; attuning a fourth is blocked with a message. A file that already has more
  keeps them and shows a warning.
- Charges are typed in by the player. The DM build may suggest the maximum from the item text.

## 5. Companions, familiars, mounts and Wild Shape

- A Companions tab. Add a creature by searching beasts, or type one by hand. It keeps its own current
  HP, conditions and notes, and shows its stat block.
- Wild Shape: Druids keep a list of known forms and press Use form to spend a Wild Shape use and see
  the block beside the sheet. The player applies the rules differences; the app shows the rules text.
- Builder's call to confirm: the players' build ships **beast stat blocks only** (about 90, taken
  from the Monster Manual import). All other monsters stay DM-only.
- Spirits from Summon spells and Find Steed are typed by hand in this stage.

## 6. Concentration

- Casting a concentration spell marks it on the sheet. Casting another replaces it, after a warning.
- Taking damage while concentrating shows the save DC (10 or half the damage, whichever is higher,
  maximum 30) with buttons Held and Lost. Dropping to 0 HP ends it.

## 7. Casting with spell slots

- Each prepared spell has a Cast button. Pick a slot of the spell's level or higher that is unused;
  the app marks it used and shows the higher-level text. Pact slots work the same way.
- Cantrips use no slot. Ritual spells offer Cast as ritual, which uses none.
- Undo sits in the confirmation message.

## 8. Undo level up

- Ways considered: (a) store what the sheet looked like before the level up and restore it;
  (b) work backwards from the list of changes. (a) is picked: it cannot miss a change.
- Only the parts a level up changes are restored (classes, hit points maximum, features, spells,
  ability scores, proficiencies, spell slots). Inventory, coins, notes and damage taken stay.
- Hand edits made to those restored parts after the level up are lost; the button says so first.
- Works for level ups made after this update, one level at a time, newest first.

## 9. Circle of the Land and Artificer Infusions

- Circle of the Land: the sheet has a Land choice, changeable on a long rest. Its spells for that
  land become always prepared. Needs the importer to read the four tables.
- Artificer Infusions (Tasha's, legacy): imported as a list. An Artificer picks known infusions and
  marks which items are infused, with the limits from the class table.

## Done when

- No control in either build rolls a die.
- Each feature above works in the built app, with unit tests for its rules and an end-to-end test
  for its main path.
- Existing character files open with nothing lost.

## Left to the builder

Layout within the existing style, field names, order of work inside the stage, and wording.
