// The shape of a character JSON file. This file is the source of truth for
// the format; docs/milestone-0-design.md describes the reasoning.
//
// Rule of thumb: the file stores what the player chose and what has happened
// in play. Anything that can be worked out (modifiers, save DC, passive
// Perception) is calculated by the functions in src/shared/rules.

import type { MonsterStats } from '../rules/encounter'
import type { Activation, Duration, Modifier, RestType, Trigger } from './effects'

export type Ability = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha'
export type ProficiencyLevel = 'none' | 'proficient' | 'expertise'
export type Land = 'arid' | 'polar' | 'temperate' | 'tropical'

export const CURRENT_SCHEMA_VERSION = 1

export interface CharacterFile {
  schemaVersion: number
  id: string
  name: string
  player: string
  portrait: string | null // small embedded image (data URL)

  // Which rules this character uses. 2024 is the only one the app builds for;
  // 2014 books are allowed as "legacy" content on a 2024 character.
  ruleset: '2024'

  // 2024 origin: the background's +2/+1 (or +1/+1/+1) and the Origin feat.
  // Species from older books give no ability increases (2024 PHB, chapter 2).
  origin: { backgroundIncreases: Partial<Record<Ability, number>>; originFeat: string }

  // Links to imported rules data. Empty until the data pack exists (Milestone 2+).
  speciesId: string | null
  backgroundId: string | null
  levels: LevelRecord[]
  // What each level up changed, newest last, so it can be undone. Missing on older files.
  levelUndo?: LevelSnapshot[]

  // Set on characters made with the creator: what was picked for the species, by choice id (also size and spellAbility).
  // perLevelHp: hit points a trait or feat adds again on every character level.
  creator?: { speciesChoices: Record<string, string>; perLevelHp?: { name: string; hp: number }[] }

  // Hand-entered labels shown on the sheet until the links above are filled.
  speciesName: string
  backgroundName: string

  abilityScores: Record<Ability, number>
  manualValues: ManualValues
  proficiencies: Proficiencies

  attacks: Attack[]
  spellcasting: Spellcasting
  spells: SpellEntry[]
  inventory: InventoryItem[]
  // Artificer infusions known; itemRowId is the inventory row infused, if any. Missing on older files.
  infusions?: { id: string; infusionId: string; name: string; itemRowId: string | null }[]
  coins: Coins
  // Familiars, mounts, spirits; and a Druid's known Wild Shape forms. Missing on older files.
  companions?: Companion[]
  knownForms?: MonsterStats[]

  defenses: { resistances: string[]; immunities: string[]; vulnerabilities: string[] }
  senses: string[]

  // Features, traits, homebrew, curses. Anything with `uses` shows as a
  // resource counter in the right column.
  customEffects: CustomEffect[]

  state: PlayState
  dmOverrides: {
    featureLevels: Record<string, number>
    replacedEntries: Record<string, string>
    modifiers: Modifier[]
  }
  notes: Record<string, string>
  // Ids of gifts from the live table already on this sheet, newest last. Missing on older files.
  liveGifts?: string[]
}

// Any number set here is used instead of the calculated value. In Milestone 1
// everything is entered here by hand.
export interface ManualValues {
  classes: ManualClass[]
  maxHp: number | null
  proficiencyBonus: number | null
  armorClass: number | null
  speed: number | null
  initiativeBonus: number // extra on top of Dex
}

export interface ManualClass {
  name: string
  subclass: string
  level: number
  hitDie: number // 6, 8, 10 or 12
  land?: Land // Circle of the Land druids: the land chosen at the last Long Rest
}

// One record per level taken, in order. Filled by the level-up wizard (Milestone 3).
export interface LevelRecord {
  classId: string
  classLevel: number
  hp: { method: 'max' | 'average' | 'rolled' | 'manual'; value: number }
  choices: Record<string, string[]>
}

// The parts a level up changes, as they were just before it.
export interface LevelSnapshot {
  label: string // e.g. "Cleric level 5"
  hpGain: number
  classes: ManualClass[]
  maxHp: number | null
  proficiencyBonus: number | null
  customEffects: CustomEffect[]
  spells: SpellEntry[]
  abilityScores: Record<Ability, number>
  proficiencies: Proficiencies
  slotsMax: number[]
  levelCount: number
  perLevelHp?: { name: string; hp: number }[] // creator characters; missing in older snapshots
}

export interface Proficiencies {
  savingThrows: Ability[]
  skills: Record<string, ProficiencyLevel> // skill id -> level; missing means none
  armor: string[]
  weapons: string[]
  tools: string[]
  languages: string[]
}

export interface Attack {
  id: string
  name: string
  ability: Ability
  proficient: boolean
  attackBonusExtra: number // magic weapon bonus and the like
  damage: string // dice, e.g. "1d12"
  damageType: string
  addAbilityToDamage: boolean
  damageBonusExtra: number
  mastery: string // weapon mastery property name, as written by the player for now
  range: string
  notes: string
}

export interface Spellcasting {
  ability: Ability | null
  slotsMax: number[] // index 0 = level 1 slots ... index 8 = level 9
}

// What the books say about a spell, copied onto the character when a known spell is picked.
// Every field is optional on old files; a spell typed by hand has no details.
export interface SpellDetails {
  school: string
  castingTime: string
  range: string
  components: string
  duration: string
  concentration: boolean
  ritual: boolean
  description: string
  higherLevels: string | null
  classes: string[]
  source: string
}

export interface SpellEntry {
  details?: SpellDetails
  id: string
  spellId: string | null // link to imported spell, later
  name: string
  level: number // 0 = cantrip
  prepared: boolean
  alwaysPrepared?: boolean // granted by a subclass, species or feat; not counted against the limit
  markedBy?: string // the subclass that made it always prepared, so a change of land can take that back
  notes: string
}

export interface InventoryItem {
  id: string
  itemId: string | null // link to imported item, later
  name: string
  quantity: number
  weight: number // per item, in pounds
  equipped: boolean
  attuned: boolean
  notes: string
  charges?: { max: number; used: number; resetOn: RestType | 'none' }
}

export interface Companion {
  id: string
  name: string
  block: MonsterStats | null // null for one typed by hand
  hpMax: number
  hpCurrent: number
  conditions: string[]
  notes: string
}

export interface Coins {
  cp: number
  sp: number
  ep: number
  gp: number
  pp: number
}

export interface CustomEffect {
  id: string
  name: string
  kind: 'feature' | 'trait' | 'condition' | 'curse' | 'boon'
  source: string // where it comes from, e.g. "Barbarian 1" or "DM"
  description: string
  activation: Activation
  active: boolean
  uses: { max: number; used: number; resetOn: RestType | 'none' } | null
  modifiers: Modifier[]
  triggers: Trigger[]
  duration: Duration
}

export interface PlayState {
  hpCurrent: number
  tempHp: number
  tempHpExpires: Duration | null
  hitDiceUsed: Record<string, number> // "d12" -> dice spent
  deathSaves: { successes: number; failures: number }
  inspiration: boolean
  exhaustion: number
  conditions: string[]
  spellSlotsUsed: number[] // same indexing as slotsMax
  toggles: Record<string, boolean>
  // In-game minutes since the campaign started (the DM's clock; see effects.ts). Missing means 0.
  gameMinutes?: number
  // The spell being concentrated on. Missing or null means none.
  concentration?: { spellEntryId: string; name: string } | null
}
