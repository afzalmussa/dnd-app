# DMs Toolbox (DnD Character Manager)

The DM's build is called DMs Toolbox; the players' build is called Heroes Toolbox. They keep their old data folders, `%APPDATA%\DnD Character Manager` (DM) and `%APPDATA%\DnD Character Manager Players` (players).

A Windows desktop character manager for our D&D group, using the 2024 Player's Handbook rules.

- `app/` is the Electron + React + TypeScript app.
- `tools/book_import/` is the Python book import.
- `docs/milestone-0-design.md` explains the layout, data schema and decisions.

The PDFs, the OCR cache, the generated data pack and the import reports are
git-ignored and never leave your PC.

## Running the app (development)

From PowerShell (not as Administrator), in the project folder:

```
cd app
npm install
npm run dev
```

`npm run dev` opens the app with live reload: save a source file and the window updates.

## Checks

```
cd app
npm test            # unit tests for the rules maths
npm run typecheck   # TypeScript type check
```

## Where characters are saved

`%APPDATA%\DnD Character Manager\characters\`, one JSON file per character.
Changes save automatically about half a second after you stop typing.

## Book import (DM's PC only)

```
python -m venv .venv
.venv\Scripts\python -m pip install -r tools\book_import\requirements.txt
cd tools\book_import
..\..\.venv\Scripts\python import_books.py --book phb24 --only classes:barbarian,cleric,wizard
```

Needs Tesseract at `C:\Program Files\Tesseract-OCR`. Output: `data-pack/phb24/classes.json`, `reports/import-report-phb24.html`, `reports/fixes-phb24.json`.

## Using the sheet (Milestone 3 pieces)

- **Spells tab:** type a spell name in "Add a spell" and pick it from the list. School, casting time, range, components, duration and the description are copied from the book data. Click a spell's name to open its details.
- **Inventory tab:** pick an item name from the list to fill in its weight. The tab shows carried weight against the limit (Strength x 15 lb).
- **Level up** (top bar): a guided wizard. It lists what the new level gives you and asks only for the choices that level needs: hit points (type the die you rolled, or take the average), subclass, ability score improvement or feat, new cantrips and spells, expertise, weapon mastery. A new class starts at level 1 (multiclassing), with the PHB prerequisite check and multiclass spell slots.
- **Prepared spells:** the Spells tab counts prepared spells and cantrips against your class table, and lists the whole class list to prepare from. Always-prepared spells (subclass ones are marked for you; tick "Always" in Edit sheet for species or feat spells) do not count.
- **Check sheet** (top bar): offers missing class and subclass features, missing always-prepared subclass spells, and removal of outdated ones. Nothing changes until you press Apply. It includes a Circle of the Land druid's spells once a land is chosen (see below).
- **Export PDF** and **Send to DM** (top bar, and at the end of a level up): Send to DM writes the PDF and the character file into the folder chosen in Settings (asked the first time).
- **Import a PDF** (Characters, Import from file): reads sheets this app exported (exactly, including the character file attached inside) and fillable Aurora Builder sheets. From an Aurora sheet, class and subclass features come from the book data; species traits, feats, spells, items and numbers come from the sheet. Check the Session Notes afterwards, then run **Check sheet**. Scans, pictures and Roll20 prints are not read by the app (Roll20: `tools/book_import/roll20_sheets.py`).
- **D&D-style PDF:** to print in the usual character sheet layout, make the blank template once from any sheet exported by Aurora Builder: `.venv\Scripts\python.exe tools\sheet_template\make_template.py "path\to\sheet.pdf"`. It strips that character's values and writes `data-pack\sheet-template\template.json` (git-ignored, copied into builds with the data pack). Spells and full feature text follow on extra pages. Without the template the PDF uses a plain layout. Gender, age, personality traits, deity and the like are left blank because the app does not store them.
- All of it reads `data-pack/` (made by the book import). Without it, the lists are empty and you can still type everything by hand.

Re-run the full import: `python tools\book_import\import_books.py --book phb24` (and `xge`, `tce`, `bgg`, `dmg`, `mm`), then `python tools\book_import\multiclass.py`.

- The `phb24` run also reads the conditions from the Rules Glossary (`data-pack/phb24/conditions.json`).
- The `tce` run also reads the Artificer Infusions (`data-pack/tce/infusions.json`).
- The `dmg` run also reads the 2014 encounter XP thresholds and multipliers (`data-pack/dmg/encounter-xp.json`). To remake only that file: `python tools\book_import\import_books.py --book dmg --only encounterxp`. Problems are printed, listed in the report and kept in the file's `source.flags`.
- The `mm` run ends with `make_beasts`, which copies the Beast stat blocks to `data-pack/beasts/beasts.json`. To remake only that file: `python tools\book_import\make_beasts.py`.

The Artificer (Tasha's, a legacy 2014 class) is imported by the `tce` run: its table, features, four Artificer Specialists and spell list. Its printed table loses a few "1" digits in the scan; those cells are filled from the Ranger and Paladin half-caster tables and listed in the report. Artificer spells it could not match (not yet imported, such as Longstrider and Expeditious Retreat) are flagged. Prepared spells follow the rule text (Intelligence modifier + half your levels, rounded up), not a table column.

## Character creator

**New character** (Characters) opens a guided creator: class and level, background, species, ability scores (standard array, point buy, or totals you rolled and type in), class choices, spells, equipment and review. It uses the 2024 Player's Handbook; legacy backgrounds and species are marked "(legacy)". **Blank sheet** makes an empty sheet to fill in by hand, which is also how to make an Artificer (not in the creator). With a starting level above 1, the level-up screens open after Create, one level at a time with **Next level** after each (you may pick another class). The character is saved after each level; if you close them, carry on later with **Level up**. Type extra gold or items for a higher starting level by hand.

The creator needs the species, background and class data. After an app update that changes the import, run on the DM's PC `python tools\book_import\import_books.py --book phb24` (use `.venv\Scripts\python` if the venv is not active), then build again.

Check the Review step's notes and the new features' text: these are recorded as text, for you to apply by hand.

- Fighting Styles other than Defense; the Healer, Lucky, Savage Attacker and Tavern Brawler feats; parts of others (Alert's initiative swap, Crafter's discount and crafting, Musician's song, changing a Magic Initiate spell).
- A legacy background's feat and any language it lets you choose (a named language, such as Giant, is added for you), and the Thaumaturge or Magician skill bonus.
- Eldritch Invocations and other written choices, which you type. The Fighting Style a Paladin or Ranger gets at level 2 is also a typed note.
- A feat taken through Ability Score Improvement adds its text only (Tough on a character made in the creator also adds its hit points).

Known limits:

- Armor Class is stored as a fixed number: it does not follow later Dexterity, Constitution or Wisdom increases. The Defense "wearing armor" switch does not follow inventory changes.
- A Monk's Martial Arts damage die on attack rows stays 1d6 at higher levels, and there is no Unarmed Strike row.

## At the table: sheet tools

### No dice

Neither app rolls anything: you roll at the table, and the sheet shows the modifiers and damage dice. Where a roll changes the sheet you type it in. To spend a Hit Die, type the roll and press Spend (the app adds Constitution). At level up, type the hit point roll or take the average. At 0 hit points, press Success, Failure, Natural 20 or Natural 1 for a death save. The only random thing left is music Shuffle.

### Search and condition rules

**Search** in the toolbar, or Ctrl+K, looks through spells, items, feats, class and subclass features, conditions and, in the DM's app only, monsters. Type at least two letters and pick a result to read it. Hover over a condition on the sheet or on a companion to read its rules.

### Casting and concentration

On the Spells tab, prepared spells and cantrips have a **Cast** button. Choose an unused slot of the spell's level or higher; cantrips use none, and ritual spells also offer Cast as ritual. The message that follows has an Undo button, offered until slots or concentration change again. A Warlock's pact slots are cast the same way: level up sets their number and level, and a Short Rest restores them while Warlock is your only spellcasting class. A Warlock who also has another spellcasting class manages pact slots by hand: add them again (Edit sheet) after each level up, and clear them yourself after a Short Rest.

Casting a concentration spell shows it under your hit points; casting another asks before replacing it. Damage taken through the sheet shows the save DC (10 or half the damage, whichever is higher, at most 30): roll it, then press Held or Lost. Dropping to 0 hit points or taking a Long Rest ends concentration, and End does so by hand.

### Item charges and attunement

On the Inventory tab, **Add charges** gives an item a maximum and says when charges return: short rest, long rest or by hand. Picking an item whose book text prints a number of charges fills it in. Tick a box for each charge used. After a rest the app asks how many each item regained; blank means all. A fourth attuned item is refused. A sheet that already has more keeps them and shows a warning.

### Undo level up

**Undo level up** (top bar) takes back the newest level up, one at a time, for level ups made since this feature was added. It restores classes, hit point maximum, features, spells, ability scores, proficiencies and spell slots, so hand edits made to those since are lost (it asks first). Inventory, coins, notes, conditions and damage taken stay.

### Circle of the Land

The Spells tab of a Circle of the Land druid has a **Land** choice: arid, polar, temperate or tropical. That land's spells for your level become always prepared, and changing it removes the ones the old land added. Change it after a Long Rest; the app does not enforce that.

### Artificer infusions

An Artificer has an Infusions list on the Features and Traits tab, with the known and infused-item limits from the class table. With Edit sheet on, learn or forget infusions. At any time, choose which inventory item holds each one; removing the item frees the infusion.

### Companions and Wild Shape

The **Companions** tab holds familiars, mounts and other creatures, each with its own hit points, conditions and notes, and a beast's stat block. Add a beast by searching, or type any creature (such as a summoned spirit) by hand; a hand-typed one has no stat block, so keep its numbers in its notes. Druids also keep known forms there: **Use form** spends a Wild Shape use and shows the stat block and your Wild Shape rules text beside the sheet until you close it. The app does not change your numbers for you. A Short Rest gives back one Wild Shape use and a Long Rest all of them.

## Windows build (Milestone 5)

```
cd app
npm run dist
```

Makes `app\release\DMs Toolbox-<version>-win.zip` and a portable `.exe` that run without installing anything. The data pack (`data-pack\`) is copied in as a resource; the PDFs, OCR cache and reports are not. Run the book import first so the data pack exists.

## Sharing with the party

- **Settings** (toolbar): choose the folder characters are saved in (a shared Google Drive folder works), the folder your corrections and homebrew are saved in, and whether this PC is the DM's.
- **DM view** (toolbar): all party sheets at a glance (HP, AC, passive Perception, spell slots, resources, conditions). It only reads the folder and never changes a sheet.
- **Campaign clock:** on the DM's PC (Settings, DM) the DM view can advance the in-game time. It is saved as `campaign.json` in the save folder. Players' apps read it every few seconds and end effects and temporary HP whose time has run out. If the file is there but cannot be read (half synced, or damaged by hand), or its game time is not a number when you press Advance, nothing is written over it; the DM view says so when you try to advance or save.
- **Calendar and weather:** in the DM view, **Calendar…** takes your months, one per line with the number of days (`Hammer 30`; a festival is a month of 1 day), and the date of Day 1. The clock then reads like `3 Mirtul 1492, 09:30 (Day 12)`; without a calendar it stays `Day 12, 09:30`. **Weather** is a line you type and **Save**; it never changes by itself. Players see the date and weather beside the game time on the Features tab.

## Story wiki

The **Wiki** button switches to your story notes: **My Notes** (private, a folder on your PC) and the **Party Wiki** (a shared folder, normally the Google Drive player wiki). Pages are plain Markdown, so Obsidian can open the same folders. Choose both folders in **Settings**.

Supported: `[[links]]` (with labels, headings and `Folder/Page` paths), `![[image.png]]`, `#tags`, callouts (`> [!note] Title`), front matter (shown as properties and saved back unchanged), folder notes, "Linked from", search, rename (updates links), delete (Recycle Bin). If a page was changed elsewhere while you had it open, you choose: load theirs, keep yours, or save yours as a copy. Not supported: Obsidian plugins and embedding one note inside another.

**Tabs:** click a page to show it in the current tab; Ctrl+click, middle-click or right-click **Open in new tab** opens another tab. **+** opens an empty tab, which the next page fills. Close a tab with its ×, a middle-click or Ctrl+W; switch with Ctrl+Tab and Ctrl+Shift+Tab; drag tabs to reorder them. Each tab keeps its page, scroll position and read or edit mode. The tabs, open folders, search and tree scroll are remembered per campaign, so the wiki is as you left it after another screen, a pop-out or a restart. Renaming or moving a page keeps its tabs; deleting it closes them. A remembered page that can no longer be read (deleted elsewhere, or its folder not chosen) keeps its tab and says so. Typed text is saved at once when you leave the page; if the file was changed elsewhere meanwhile, your version is saved as a copy next to it and nothing is overwritten.

## Sharing notes with the players (DM)

Everything shared goes through folders, so Google Drive does the syncing. Nobody needs to be online at the same time: players see changes when Drive syncs and the app refreshes the Wiki on its own.

1. **Settings** (DM PC): choose **My Notes** (your private vault), the shared **Party Wiki** folder, and set the role to **DM**. For secrets, add a **Player folder** per player: a separate Drive folder shared with that player only.
2. **Players:** choose the Party Wiki folder, and (for secrets) the **From the DM** folder that you shared with them.
3. **Write your notes** in My Notes as usual, and paste in monologues, place descriptions or dialogue. Everything stays private unless you mark it:
   - select text in the editor and click **Share selection** (the whole party sees it), or **Secret for…** (one player sees it);
   - this is a plain callout: `> [!share] Title` or `> [!secret Auriviel] Title`, so Obsidian shows it too.
4. **Publish this page** or **Publish all** (end of session). Only the marked parts are copied to `Party Wiki/DM Shares/` (with an `Index.md` front page) and each player's private folder. Your own page is never changed.
5. **Copy for WhatsApp** copies the shared text so you can paste it into a chat. WhatsApp itself cannot be connected to the app, so that step stays manual.

Secrets are only as private as the Drive folder: share each player's folder with that player only.

## Encounters (DM)

**Encounters** in the toolbar (DM only): every party member with live health and one line of battle numbers (AC, initiative, passive Perception, speed, slots, conditions), refreshed from the DM folder every few seconds. **Add enemy** is a search box over the Monster Manual (504 stat blocks, imported with `python tools\book_import\import_books.py --book mm`); picking one fills in its numbers. Enemy abilities appear as chips: hover one to read what it does. That import also writes the Beast stat blocks to `data-pack/beasts/beasts.json` (or run `python tools\book_import\make_beasts.py`); those are the only monsters the players' build ships, for the Companions tab and Wild Shape. The app never rolls dice. Enter initiative, press Next turn, use Dmg / Heal on enemies. Total XP is shown, and beside it the difficulty: the band, the adjusted XP and the party's thresholds. It uses the **2014 DMG** numbers (the 2024 DMG is not imported): every enemy with XP counts, defeated or not, and the party is the characters in the fight whose sheet is in the DM folder; others are named as not counted. Without a good `data-pack/dmg/encounter-xp.json` (never imported, or the import flagged problems) it says to run the DMG import: `python tools\book_import\import_books.py --book dmg --only encounterxp`. The encounter is remembered on this PC.

**Limited abilities:** an enemy with legendary actions, an N/Day or a Recharge ability gets a uses line, read from its stat block (for homebrew, write `(2/Day)` or `(Recharge 5–6)` in the entry name, and `Legendary Action Uses: 3 (4 in Lair).` in an unnamed legendary action). Click a dot to spend or return a use. Click a recharge ability to mark it spent, and again to make it ready. On that creature's turn each spent one says what to roll on your own d6, with **Recharged** for when it comes back; "after a Short or Long Rest" abilities only come back by clicking. Legendary uses refill when Next turn reaches the creature. Tick **In lair** (shown when the block mentions a lair) for the lair numbers.

**Homebrew monsters:** in the **Content editor**, pick **Monsters**. **New monster** gives a blank form; to change a book monster, pick it, press **Copy as new**, change the copy and **Save** (every kind of entry has Copy as new). The modifier is worked out from each score, and a save equal to the modifier follows it; a different (proficient) save stays. A number box takes effect when you leave it; text that is not a number is ignored. Emptying **Legendary uses** removes the legendary line and any text after it. Write a recharge or per-day count in an entry's name, as the books do. **Edit as JSON** reaches anything the form lacks. If your corrections or homebrew file cannot be read (half synced, or damaged by hand), Save and Delete say so and leave it as it is. Homebrew and edited monsters show a `homebrew` chip in Add enemy. The players' build has no monster editor.

**Prepared fights:** build the enemies, press **Save fight…** and give it a name (saving under the same name asks to replace it). Only the enemies are kept, at full hit points with no initiative and nothing used or spent; their conditions, notes and **In lair** stay. The **Prepared** sub-tab lists each saved fight with its enemies, total XP and difficulty for the current party. **Load** replaces the enemies in the current fight (it asks first if there are any), keeps the party with initiative cleared and starts at round 1; **Delete** removes the saved fight. Prep is one file per campaign, `dm-prep/<campaign>.json` in the app's data folder, and Back up includes the whole `dm-prep` folder. A file that cannot be read, or has entries the app cannot use, is kept next to it as `<campaign>.damaged-<time>.json` and never written over.

**Scenes:** the **Prepared** sub-tab also keeps scenes. **New scene…** takes a name and any of: a wiki page (My Notes or Party Wiki), a song (a saved music link or a folder song; a folder song plays on through its folder), ambience loops from the sound board, and a saved fight. **Start** stops the other loops, starts the scene's loops and song, loads the fight (asking first if the current fight has enemies; Cancel keeps the fight and starts the rest) and opens the page in a new wiki tab. The main window then shows the wiki; if the wiki is popped out the page opens there and the main window stays on Encounters. Unsaved wiki text is saved first, as when you switch tabs. A part that is gone (page deleted, sound or song missing, saved fight deleted) is skipped, and one message names it. **Edit** and **Delete** (asks first) change the list.

**Random tables:** the **Tables** sub-tab keeps your own tables (the app ships none). **New table…**, then type or paste one row per line: `1-3 A pouch of buttons`, `01–05: Rusty key`, `00 Dragon egg` (00 is 100), or no numbers at all, and the rows are numbered 1, 2, 3. The die is worked out from the numbers (`d6`, `d100`, or `2–12` for a 2d6 table). Gaps, overlaps and lines missing a number are listed under the table. Roll your own dice and type the number in **Rolled**: that row is highlighted, or it says there is no row. **Set as weather** puts the highlighted row on the campaign weather. Text is saved as you type, with the rest of your prep.

## Live table

**Opening it (DM):** **Encounters**, then the **Live table** sub-tab, then **Open the table**. It shows the join code and the addresses to read out. The table never opens by itself and is closed again after **Close the table** or quitting. **New code** replaces the code. The party list is the sheets in the DM folder, with who is connected and from which address; **Disconnect** drops a player.

**Sending (DM):** under **Send to a sheet**, pick a party member and an item (pick from the item list or type a name, with quantity, weight and notes), coins or a condition, then **Send**. It works with the table closed too. **Gifts** shows each one as waiting or delivered. **Forget** (only while it waits and the player is not connected) throws the gift away for good: an item the player took from the stash, or a share of split coins, does not go back to the stash. A delivered gift cannot be recalled.

**Party stash (DM):** **Add to stash** takes an item or coins, **Remove** deletes an item. **Split coins** divides each kind of coin among the ticked party members (the connected ones unless you change the ticks), rounded down, never converting; the rest stays in the stash. The stash and the gift list are one file per campaign, `live/<campaign>.json` in the app's data folder.

**Shared map (DM):** on the **Maps** sub-tab, tick **Shared with players** to show one map to the table (only one at a time). Players see its revealed part, with fog black, and your visible tokens; hidden tokens, hidden pins and DM notes never leave this PC. **Players can move their tokens** lets each player drag the token that is theirs onto revealed cells; untick it to lock movement. The picture is made again whenever the fog or grid changes, which can take a moment; if the map is too detailed to share, the Maps tab says so.

**Story (DM):** the **Story** sub-tab keeps quests (title, status) and NPCs (name), each with **What the players know** and **DM notes (never sent)**. New ones are hidden; players see the ones ticked **Revealed**, never the DM notes, and only the first 2000 characters of what they know. Text saves as you type.

DMs Toolbox can host a live table on the local network; Heroes Toolbox joins it. It listens on port 47474 (the next free one up to 47483 if taken) on this PC's IPv4 addresses, and only answers computers on a private network (home or LAN addresses); anything else is cut off. The first time, Windows asks whether to let DMs Toolbox through the firewall: choose **Private networks** only. The app never changes firewall settings.

**Join code:** 8 letters and digits, shown as `ABCD-EFGH` (dashes and case do not matter when typed), new each time the table opens. One computer that types 5 wrong codes within 10 minutes must wait 5 minutes. After 30 wrong codes in all, nobody can join until the DM makes a new code. A player joins as a character whose sheet is in the DM folder, and the name shown is the one on that sheet; each character can be at the table once (a player whose app closed without leaving can join again from the same PC), and at most 10 at a time. Web browsers cannot reach the table. Players only receive the party stash, the quests and NPCs marked revealed, the names of who is connected, and what the DM sends them.

**Joining and gifts:** the player types the DM's address as shown (for example `192.168.1.20:47474`; only private network addresses, no names) and the code. If the link drops, the app reconnects by itself (after 1 second, waiting longer each time up to 15 seconds); when the DM closes the table, restarts or disconnects the player, it says why and the player joins again. A gift from the DM counts as received only after the player's sheet with it has been saved; until then the DM sees it waiting, and it is sent again on the next join, so closing either app never loses or doubles one. The table closes when the DM quits, switches or deletes a campaign, or switches Settings to Player; a player leaves it on quit and on a campaign switch.

**Map (players):** while the DM shares a map, the Party tab shows a **Map** section with the part the DM has revealed (the rest is black) and the tokens the DM shows. Your own tokens have a yellow ring. When the DM allows movement, drag your token to a revealed cell; it shows dimmed there until the DM's copy answers, and a refusal (locked, not your token, fog, off the map) is written under the map. The map is kept in memory only and is not saved with the sheet.

**Party tab (players):** every sheet has a **Party** tab. **Join the table** takes the address (remembered) and the code, then **Join**; the line below says `Connected as <name>`, `Reconnecting…` or `Not connected: <reason>`, and **Leave** leaves. The link belongs to the open character: it stays while you use the Wiki or Search, and opening another character leaves the table. Items, coins and conditions from the DM land on the open sheet without touching what you were typing, and are saved with it. Below are the party stash (**Take** moves a whole row onto your sheet; if someone else took it first you are told), and the quests and NPCs the DM revealed. When not connected the tab shows what it last saw, with "Last seen <time>; not connected". Reopening the same sheet before it saved, or opening an older copy of it, asks the DM's app to send any gift it does not hold again.

## Player screen and maps

**Player screen (DM):** **Encounters**, then the **Player screen** sub-tab, then **Open the screen**. With a second monitor the screen opens full screen there; with one it opens as a normal 1280×800 window you can move, resize or cast. Double-click the screen to switch full screen. It is never reopened by itself after a restart, and it closes when the main window closes, when you switch or delete a campaign, or when Settings is switched to Player. Heroes Toolbox has no player screen.

**What it shows:** only what you choose here. **Show** picks **Nothing** (black), a map or a handout. **Initiative** shows the turn order from the **Fight** sub-tab (only those with an initiative number, the current one marked, enemies at 0 HP left out; no hit points, AC or conditions); it is empty until Encounters has been opened once since the app started. Without **Enemy names** enemies show as "Enemy". The screen window has no access to the app: it is sent only the finished view, never your prep.

**Handouts:** **New handout…** makes one with a title; type its text (up to 4000 characters, shown as plain text). **Picture…** picks a PNG, JPEG or WebP picture: it is checked and copied into the app's data folder (`map-images`) under a name made from its contents, so the original can move or go. **Remove picture** takes it off the handout, **Show** puts the handout on the screen, **Delete** asks first. Everything saves as you type.

**Battle maps (DM):** **Encounters**, then the **Maps** sub-tab. **New map…** picks a picture (checked and copied as for handouts) and asks for a name; **Rename** and **Delete** (asks first; deleting the map on the screen sets the screen to Nothing). The **Grid** box sets the cell size in picture pixels (8 to 1000), the offsets, feet per cell and **Show grid**; the columns and rows are counted from the picture (at most 200 each) and a refused value says why. Changing the grid so the number of cells changes clears the fog and asks first. **Fog** hides what you have not revealed: **Reveal** and **Hide** drag a rectangle of cells, **Reveal all** and **Hide all** do the whole map. You see fogged cells dimmed; the player screen sees them black. **Add party** puts one token per party sheet (not yet on the map), **Add enemies** one hidden token per enemy in the current fight (by name), **Add token** a blank one. Pick a token in the list or on the map to change its label, colour, size (1 to 4 cells) or **Hidden** (dashed on your view), or to **Remove** it. With **Move**, drag a token and let go on a cell. Scroll to zoom and drag with the right button to move the view (neither is saved). **Show on screen** puts the map on the player screen with only the unhidden tokens that stand on revealed cells. **Measure** drags from cell to cell and shows the distance beside the pointer (each square 5 feet, diagonals too; never saved or sent to the screen). The **Templates** box sets a shape (sphere or cylinder, cube, cone, line), a size in feet (5 to 500) and a colour; with the **Template** tool click the point of origin (snapped to half cells), drag to aim (cubes snap to four directions) and let go to add it. The cells it covers are coloured, and the list has **Shown on screen** (on when placed; a shown template whose origin is under fog is not sent) and **Remove**. **World map pins:** the **Pin** tool places a pin where you click (not revealed, label "Pin"); pick it in the **Pins** box to set its label (60 characters), a page from My Notes or the Party Wiki (or none), **Revealed**, or **Remove** it. With **Move**, drag a pin to shift it, or click one that has a page to open that page in a new wiki tab (text you were typing in the wiki is saved first; a page that was deleted says "Page not found"). The player screen shows only the label of a revealed pin that is not under fog, never its page. Every change is saved the moment you let go of the mouse or leave a box, so switching sub-tab, screen or campaign, or closing the app, loses nothing.

## Players' edition

`npm run dist:player` (in `app`) builds a version for your players with no bestiary, encounter screen, DM view or publishing, and without the Monster Manual and DMG data. The role is fixed to player. Output goes to `app/release-player`. The normal `npm run dist` build is the DM's.

## Sound tab (DM)

**Sound** in the toolbar (DM only; the players' edition does not contain it). Pick a category, click a sound: effects play once and can overlap, ambience and music loop (click again to fade out). One volume slider and **Stop sounds**. Sounds keep playing while you use other tabs. **Streaming music** holds links you save: paste a YouTube video link (a bare playlist link does not work; open a video in the playlist and copy that) (the name fills in from YouTube, or type your own), then Play. A bar shows the position: use the slider, or the 10-second back and forward buttons, to move through the song, plus Pause and a volume slider. YouTube's own embedded player is blocked inside desktop apps, so the app plays the video's page in a hidden window. Nothing is downloaded. Spotify cannot be played inside the app; use a YouTube link or a direct link to an mp3/ogg file.

The sounds are files in the sound folder (Settings, "The sound library"; while developing it is `audio\` in the project). Each sub-folder is a category, each folder inside that a pack. To get a free starter library run `python tools\audio_fetch\fetch_audio.py` (add `--dry-run` to see what it would download). It reads `tools\audio_fetch\queries.json`, takes only CC0 pages from OpenGameArt, stays under the budget there (950 MB), and records every file's author, licence and page in `audio\credits.json` (hover a sound to see its credit). The `audio` folder is not in git. You can add your own files to the sound folder, for example exports from other soundboard apps you have the rights to use.

## Wiki window, session recaps, backups, tests

- **Pop out** (Wiki toolbar) opens the wiki in its own window; close it or press Wiki again to bring it back.
- **New session recap** (Wiki toolbar) makes a dated page in My Notes / Sessions with headings for the summary, what happened, NPCs, loot and XP, and a share block for the players.
- **Backups:** Settings, "Backups are saved in" (use a Google Drive folder). A zip of your characters, corrections, notes, and the DM prep and live table files of all campaigns (the `dm-prep` and `live` folders, damaged copies included) is saved once a day when the app opens, and when you press Back up now. The newest 15 are kept. Map pictures are not zipped: each one is copied once into a `map-images` folder beside the zips (they never change; none is ever deleted there). If a backup fails, Settings says why until the next one works. To restore, unzip a backup and copy its folders back to the folders Settings shows. `dm-prep`, `map-images` and `live` go back into the app's data folder (`%APPDATA%\DnD Character Manager`): close the app before copying them back.
- **Tests:** `npm test` (rules and logic), `npm run test:e2e` (starts the real app in a temporary profile and checks the toolbar for each role, the sound board, monster search, session recaps, wiki pop-out and backups).

**DM start-up:** DMs Toolbox never asks for a character when it opens (use **Characters** if you want one), and a new install is set to DM. When this PC is set to DM, the app opens straight to the screen you used last (the Wiki the first time). The party comes from the DM folder (Settings, "The DM view reads sheets from"): put each player's character file there and the Encounters tab lists them with their live hit points and slots. The encounter is remembered, and hit points live in the players' own sheets, so the next session carries on where it stopped.

## Campaigns, colours, wiki images

- **Campaigns:** Settings, "Campaign". Each campaign has its own characters, notes, party wiki, secrets, DM folder, backups and encounter; homebrew corrections and the sound library are shared. Your existing settings become the first campaign. Create more, rename or forget one (its files are never deleted); with two or more, a switcher appears in the toolbar.
- **Colours:** Settings, "Colours": pick a theme (dark grey is the default; Obsidian purple, Dragon red, Midnight, Forest, High contrast, Parchment light), then change the background, panels, text or accent colour if you like. Saved on this PC.
- **Wiki images:** `![[name.png]]` and relative images are found by file name anywhere in the folder, as Obsidian does, so images kept in an Assets folder show up.
- **Names:** the DM's app is **DMs Toolbox**; the players' app is **Heroes Toolbox**. The DM's data folder keeps its old name, so nothing moves.

## Music folders and YouTube Premium

- **Music folders:** Settings, "Music folders" (DM): add one folder per kind of music (Battle, Town, Field, Dungeon, Tavern…) and put mp3 files in each. They appear on the Sound tab under Streaming music, grouped by folder. Press Play on a song and the rest of that folder follows; the bar has previous / next, 10-second jumps, a slider and Shuffle.
- **Adverts:** YouTube plays in a hidden window that is not signed in, so it can show adverts. On the Streaming music tab press **Sign in to YouTube** and sign in with your own Premium account in the window that opens; the sign-in is remembered. Google sometimes refuses sign-ins from desktop apps; if it does, use the music folders instead.

**Wiki right-click menu:** right-click a folder or page in the wiki tree for: New note / New folder (in that folder), Make a copy, Move to…, Search in folder, Copy path (in the wiki, or on this PC), Open in default app, Show in system explorer, Rename and Delete (to the Recycle Bin), and Open in new tab for a page. Obsidian's canvas, base and bookmark entries are not in this wiki.
