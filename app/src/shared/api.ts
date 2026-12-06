// The functions the user interface can call in the main process.
// src/preload/index.ts provides these; src/main/index.ts answers them.
// Keeping the list here means both sides agree on names and types.

import type { Calendar } from './rules/calendar'
import type { Ability, CharacterFile, Coins } from './schema/character'
import type { GiftContent, ItemGift, ServerMessage } from './live/protocol'
import type { GiftRecord, LiveData } from './rules/partyLoot'

export interface CharacterListEntry {
  fileName: string
  name: string
  summary: string // class and level, or the error if the file is unreadable
  readable: boolean
}

export type LoadResult = { ok: true; character: CharacterFile } | { ok: false; error: string }

// An item from the imported data pack (weapons, armor, tools, gear).
export interface ItemInfo {
  id: string
  name: string
  category: string
  weight: number | null // pounds; null when the book gives none or "Varies"
  mastery: string | null // weapon mastery property, for weapons
  rarity: string | null // magic items
  attunement: boolean // magic items that need attunement
  charges: number | null // maximum charges, when the item text prints a number
  cost: string | null
  book: string
  ruleset: string
  armor?: { baseAC: number | null; addsDex?: boolean; dexCap?: number | null; bonus?: boolean } // bonus: a shield
  weapon?: { group?: string; kind?: string; damage?: string; damageType?: string; properties?: string[] }
}

// A spell from the imported data pack.
export interface SpellInfo {
  id: string
  name: string
  level: number | null
  school: string | null
  castingTime: string | null
  range: string | null
  components: { v: boolean; s: boolean; m: boolean; material: string | null } | null
  duration: string | null
  concentration: boolean
  ritual: boolean
  classLists: string[]
  text: string
  higherLevels: string | null
  book: string
  ruleset: string
}

// An Artificer infusion from the imported data pack.
export interface InfusionInfo {
  id: string
  name: string
  minLevel: number // artificer level; 0 when the book names none
  item: string // what can be infused; empty for Replicate Magic Item
  attunement: boolean
  text: string
}

// A condition from the PHB Rules Glossary in the imported data pack.
export interface ConditionInfo {
  id: string
  name: string
  text: string
}

// A feat from the imported data pack.
export interface FeatInfo {
  id: string
  name: string
  category: string
  prerequisite: string | null
  text: string
  supersededBy: string | null
  book: string
  ruleset: string
}

// A species from the imported data pack. `level` on a trait is the character level that grants it.
export interface SpeciesInfo {
  id: string
  name: string
  legacy: boolean // 2014 rules
  creatureType: string
  sizeOptions: ('Small' | 'Medium')[]
  speedFeet: number
  darkvisionFeet?: number // a chosen option may replace it
  resistances: string[]
  spells: { level: number; name: string }[] // every member of the species has these
  spellAbilityOptions: Ability[] // the spellcasting ability for species and option spells, picked at creation
  traits: { id: string; name: string; level: number; text: string }[]
  choices: SpeciesChoice[]
}

// A lineage or ancestry to pick.
export interface SpeciesChoice {
  id: string
  prompt: string
  options: SpeciesOption[]
}

export interface SpeciesOption {
  id: string
  name: string
  text: string
  speedFeet?: number
  darkvisionFeet?: number
  resistance?: string
  spells?: { level: number; name: string }[] // level = character level that grants it
}

// A background from the imported data pack.
export interface BackgroundInfo {
  id: string
  name: string
  legacy: boolean // 2014 style: no ability scores or Origin feat of its own
  abilityOptions: Ability[]
  originFeatId: string | null
  originFeatChoice: string | null
  grantedFeat?: string
  skillProficiencies: string[]
  toolProficiency: string | null
  languages?: string // only older books grant languages with a background, as printed
  equipment: string
}

export type ContentKind = 'spell' | 'feat' | 'item' | 'class' | 'subclass' | 'species' | 'background' | 'monster'
export type ContentOrigin = 'book' | 'edited' | 'user'

export type FolderKey = 'saveFolder' | 'contentFolder' | 'dmFolder' | 'notesFolder' | 'partyWikiFolder' | 'privateFolder' | 'audioFolder' | 'backupFolder' | 'sendFolder'

export interface BackupSummary {
  file: string
  files: number
  bytes: number
  removed: number // older backups deleted to keep the newest 15
  pictures: number // map pictures newly copied to the map-images folder beside the zips
  at: string
}

export interface MusicTrackInfo {
  id: string
  name: string
  group: string // the music folder it is in (Battle, Town, ...)
  url: string
}

export interface MusicState {
  position: number // seconds
  duration: number // seconds; 0 while unknown (a live stream)
  paused: boolean
  ad: boolean // YouTube is playing an advert, which cannot be skipped over
  title: string
}

export interface MusicControl {
  action: 'pause' | 'resume' | 'seek' | 'volume' | 'stop'
  value?: number
}

export interface SoundInfo {
  id: string
  name: string
  category: string
  group: string // the pack (sub-folder) the sound came from
  loop: boolean
  credit: string | null
  url: string
}

export interface AppSettings {
  saveFolder: string
  contentFolder: string
  role: 'player' | 'dm'
  dmFolder: string
  notesFolder: string
  partyWikiFolder: string
  privateFolder: string
  playerFolders: Record<string, string>
  audioFolder: string
  backupFolder: string // empty until chosen
  sendFolder: string // "Send to DM" puts the PDF and character file here; empty until chosen
  lastBackup: string | null
  backupError?: string | null // why the last backup failed; cleared by the next one that works
  activeCampaign: string
  campaigns: { id: string; name: string }[]
  musicFolders: { name: string; folder: string }[]
}

export interface PublishSummary {
  pages: number // pages that had something to share
  shared: number // shared parts written to the Party Wiki
  secrets: Record<string, number> // secret parts written, per player
  warnings: string[]
}

export interface WikiTreeNode {
  name: string
  path: string // inside its area, with "/" between folders; files end in .md
  type: 'file' | 'folder'
  children?: WikiTreeNode[]
}
export interface WikiPage { content: string; modified: number }
export type WriteResult = { ok: true; modified: number } | { ok: false; conflict: true; theirs: string; modified: number }
export type WikiArea = 'notes' | 'party' | 'private'

// The DM's in-game clock, calendar and weather, shared through campaign.json in the save folder.
export interface Campaign {
  gameMinutes: number
  calendar?: Calendar | null // null in a change removes it
  weather?: string
}

// The DM's live table as the Live table tab shows it.
export interface LiveStatus {
  open: boolean
  code: string
  addresses: string[] // what players type: each private IPv4 of this PC with the port
  joinsClosed: boolean // too many wrong codes: a new code opens joins again
  party: { characterId: string; name: string; connected: boolean; address: string | null }[]
  stash: LiveData['stash']
  gifts: GiftRecord[]
}

// What the player's app hears from the table: a checked message, or a change of link state.
export type LiveClientEvent = ServerMessage | { type: 'status'; state: 'connected' | 'reconnecting' | 'closed'; name?: string; reason?: string }
export type LiveResult = { ok: true } | { ok: false; error: string }

export interface AppApi {
  // Monsters from the Monster Manual (and your own), for the DM's encounter tools.
  listMonsters(): Promise<Record<string, any>[]>
  runBackup(): Promise<BackupSummary>
  musicPlay(url: string, volume: number): Promise<void>
  youtubeSignIn(): Promise<void>
  listMusic(): Promise<MusicTrackInfo[]>
  addMusicFolder(name: string): Promise<AppSettings | null>
  removeMusicFolder(index: number): Promise<AppSettings>
  musicState(): Promise<MusicState | null>
  musicControl(control: MusicControl): Promise<void>
  campaignId: string // the campaign this window opened with; switching reloads the window
  createCampaign(name: string): Promise<AppSettings>
  switchCampaign(id: string): Promise<AppSettings>
  renameCampaign(id: string, name: string): Promise<AppSettings>
  deleteCampaign(id: string): Promise<AppSettings>
  listSounds(): Promise<SoundInfo[]>
  youtubeTitle(url: string): Promise<string | null>
  getSettings(): Promise<AppSettings>
  // Opens a folder picker. Returns the new settings, or null if cancelled.
  chooseFolder(which: FolderKey): Promise<AppSettings | null>
  // DM: publish the shared and secret parts of notes. Only the DM's PC can do this.
  wikiPublish(scope: 'all' | 'page', path?: string): Promise<PublishSummary>
  // DM: pick the private folder for one player (a Drive folder shared with that player only).
  setPlayerFolder(player: string): Promise<AppSettings | null>
  removePlayerFolder(player: string): Promise<AppSettings>
  // Wiki. Paths are relative to the area's folder. Nothing outside the two folders can be touched.
  wikiTree(area: WikiArea): Promise<WikiTreeNode[] | null>
  wikiRead(area: WikiArea, path: string): Promise<WikiPage>
  wikiWrite(area: WikiArea, path: string, content: string, expectedModified: number | null, overwrite: boolean): Promise<WriteResult>
  wikiSaveCopy(area: WikiArea, path: string, content: string): Promise<string>
  wikiCreatePage(area: WikiArea, path: string, content?: string): Promise<void>
  wikiCreateFolder(area: WikiArea, path: string): Promise<void>
  wikiRename(area: WikiArea, path: string, newPath: string): Promise<string[]>
  wikiTrash(area: WikiArea, path: string): Promise<void>
  wikiCopy(area: WikiArea, path: string): Promise<string>
  wikiMove(area: WikiArea, path: string, newPath: string): Promise<string[]>
  wikiReveal(area: WikiArea, path: string): Promise<void>
  wikiOpenExternal(area: WikiArea, path: string): Promise<void>
  wikiFullPath(area: WikiArea, path: string): Promise<string>
  wikiPages(area: WikiArea): Promise<{ path: string; text: string }[]>
  onWikiChanged(callback: (area: WikiArea) => void): () => void
  setRole(role: 'player' | 'dm'): Promise<AppSettings>
  getCampaign(): Promise<Campaign | null>
  // Changes only the fields given. Refused when campaign.json exists but cannot be read.
  setCampaign(change: Partial<Campaign>): Promise<void>
  advanceCampaign(by: number): Promise<void> // DM only
  // Reads every character file in the DM folder. Never writes to it.
  listParty(): Promise<import('./rules/party').PartyMember[]>
  // The DM's saved fights, tables and scenes for this campaign. Empty, and not saveable, in the players' build.
  getDmPrep(): Promise<import('./rules/dmPrep').DmPrep>
  saveDmPrep(prep: import('./rules/dmPrep').DmPrep): Promise<void>
  // Opens the file dialog and copies the chosen picture in under its hash; null when cancelled. Refused in the players' build.
  importMapImage(): Promise<import('./rules/maps').MapImageRef | { error: string } | null>
  // DM, player screen: a second window that shows only what screenView builds. Refused in the players' build or when the role is not DM.
  screenOpen(): Promise<void>
  screenClose(): Promise<void>
  screenIsOpen(): Promise<boolean>
  // The Fight tab's turn order; main keeps the last one for the screen.
  screenInitiative(input: import('./rules/screenView').InitiativeInput): Promise<void>
  onScreenStatus(callback: (open: boolean) => void): () => void
  // The DMG encounter XP table; null in the players' build, or when missing or invalid.
  getEncounterXp(): Promise<import('./rules/difficulty').EncounterXpTable | null>
  // Book entries merged with your corrections and homebrew (each has `_origin`).
  listContent(kind: ContentKind): Promise<Record<string, any>[]>
  saveContent(kind: ContentKind, entry: Record<string, any>): Promise<void>
  // Removes your version; a book entry comes back, homebrew is deleted.
  deleteContent(kind: ContentKind, id: string): Promise<void>
  listFeats(): Promise<FeatInfo[]>
  listSpecies(): Promise<SpeciesInfo[]>
  listBackgrounds(): Promise<BackgroundInfo[]>
  listInfusions(): Promise<InfusionInfo[]>
  listConditions(): Promise<ConditionInfo[]>
  // Beast stat blocks, for companions and Wild Shape; both builds have them.
  listBeasts(): Promise<import('./rules/encounter').MonsterStats[]>
  getClassData(): Promise<{ classes: unknown[]; subclasses: unknown[]; multiclass: unknown }>
  listSpells(): Promise<SpellInfo[]>
  listItems(): Promise<ItemInfo[]>
  getSaveFolder(): Promise<string>
  listCharacters(): Promise<CharacterListEntry[]>
  loadCharacter(fileName: string): Promise<LoadResult>
  // Writes the character and returns the file name used. If the name changed,
  // the old file is removed so there is still one file per character.
  saveCharacter(character: CharacterFile, previousFileName: string | null): Promise<string>
  deleteCharacter(fileName: string): Promise<void>
  // Both open a Windows file dialog. They return null if the user cancels.
  exportCharacter(character: CharacterFile): Promise<string | null>
  // Null if the user cancels the file dialog.
  exportPdf(character: CharacterFile): Promise<string | null>
  // Writes PDF + JSON into the shared folder, asking for it the first time. Null if cancelled.
  sendToDm(character: CharacterFile): Promise<string | null>
  importCharacter(): Promise<{ fileName: string; copied: boolean } | { error: string } | null>
  // DM, live table. Each change is refused in the players' build or when the role is not DM; a refused
  // stash change (full, too many coins) throws with a message to show and writes nothing.
  liveStart(): Promise<LiveStatus>
  liveStop(): Promise<void>
  liveNewCode(): Promise<LiveStatus>
  liveKick(characterId: string): Promise<LiveStatus>
  liveStashAdd(add: { item: ItemGift } | { coins: Coins }): Promise<LiveStatus>
  liveStashRemove(stashItemId: string): Promise<LiveStatus>
  liveSplit(characterIds: string[]): Promise<LiveStatus>
  liveSend(characterId: string, content: GiftContent): Promise<LiveStatus>
  liveForget(giftId: string): Promise<LiveStatus> // refused while that character is connected
  liveStatus(): Promise<LiveStatus>
  onLiveStatus(callback: (status: LiveStatus) => void): () => void
  // The DM's baked picture of the shared map (a JPEG, at most 3072 px and 5 MB), kept for players; refused with the reason.
  livePicture(key: string, bytes: Uint8Array): Promise<void>
  // A player moved their own token; the DM's window applies it and saves.
  onLivePlayerMove(callback: (m: { characterId: string; tokenId: string; col: number; row: number }) => void): () => void
  // Player, live table. The link belongs to the main process; the page only hears checked messages.
  liveJoin(address: string, code: string, characterId: string): Promise<LiveResult>
  liveLeave(): Promise<void>
  liveClaim(stashItemId: string): Promise<LiveResult>
  liveMove(tokenId: string, col: number, row: number): Promise<LiveResult>
  onLiveEvent(callback: (event: LiveClientEvent) => void): () => void
}
