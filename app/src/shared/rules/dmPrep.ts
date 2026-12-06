// What the DM prepares before a session: saved fights, random tables, scenes, quests and NPCs.
// readPrep takes whatever is in the file and keeps every entry the app can use.

import type { QuestStatus } from '../live/protocol'
import type { Combatant, MonsterStats } from './encounter'
import { IMAGE_ID, MAP_LIMITS, setGrid, type GameMap, type Handout } from './maps'

export interface SavedEncounter { id: string; name: string; enemies: Combatant[] }
export interface RandomTable { id: string; name: string; text: string }
export interface Scene {
  id: string
  name: string
  page: { area: 'notes' | 'party'; path: string } | null
  music: { id: string; name: string; url: string } | null
  loops: { id: string; name: string; url: string }[]
  encounterId: string | null
}
// `text` is what the players know once `revealed`; `dmNotes` never leaves this PC.
export interface Quest { id: string; title: string; status: QuestStatus; revealed: boolean; text: string; dmNotes: string }
export interface Npc { id: string; name: string; revealed: boolean; text: string; dmNotes: string }
export type ScreenShow = { kind: 'blank' } | { kind: 'map'; id: string } | { kind: 'handout'; id: string }
export interface ScreenSetting { show: ScreenShow; initiative: boolean; enemyNames: boolean }
// quests, npcs, maps, handouts and screen are missing from older files, and stay missing until used.
export interface DmPrep {
  encounters: SavedEncounter[]; tables: RandomTable[]; scenes: Scene[]; quests?: Quest[]; npcs?: Npc[]
  maps?: GameMap[]; handouts?: Handout[]; screen?: ScreenSetting
}

export const emptyPrep = (): DmPrep => ({ encounters: [], tables: [], scenes: [] })

type Raw = Record<string, unknown>
const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v)
const has = (v: unknown, type: 'string' | 'number', ...keys: string[]): v is Raw => isObject(v) && keys.every((k) => typeof v[k] === type)
const list = <T>(v: unknown, ok: (x: unknown) => boolean): T[] => (Array.isArray(v) ? (v.filter(ok) as T[]) : [])

const isCombatant = (v: unknown) => has(v, 'string', 'id', 'name') && has(v, 'number', 'hp', 'hpMax', 'xp') &&
  Array.isArray(v.conditions) && v.conditions.every((c) => typeof c === 'string')
const isLink = (v: unknown) => has(v, 'string', 'id', 'name', 'url')
const isScene = (v: unknown) => has(v, 'string', 'id', 'name') &&
  (v.page === null || (has(v.page, 'string', 'path') && (v.page.area === 'notes' || v.page.area === 'party'))) &&
  (v.music === null || isLink(v.music)) && Array.isArray(v.loops) && v.loops.every(isLink) &&
  (v.encounterId === null || typeof v.encounterId === 'string')
const isStory = (v: unknown, name: 'title' | 'name') => has(v, 'string', 'id', name, 'text', 'dmNotes') && typeof v.revealed === 'boolean'
const isQuest = (v: unknown) => isStory(v, 'title') && ['active', 'done', 'failed'].includes((v as Raw).status as string)

const str = (v: unknown, max: number) => typeof v === 'string' && v.length <= max
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v)
const nums = (v: Raw, ...keys: string[]) => keys.every((k) => num(v[k]))
const imageId = (v: unknown) => typeof v === 'string' && IMAGE_ID.test(v)
const isImage = (v: unknown) => isObject(v) && imageId(v.id) && nums(v, 'width', 'height') && (v.width as number) > 0 && (v.height as number) > 0
const isToken = (v: unknown) => isObject(v) && str(v.id, 100) && str(v.label, MAP_LIMITS.label) && str(v.color, 40) &&
  nums(v, 'size', 'col', 'row') && Number.isInteger(v.size) && (v.size as number) >= 1 && (v.size as number) <= MAP_LIMITS.tokenSize &&
  Number.isInteger(v.col) && Number.isInteger(v.row) && typeof v.hidden === 'boolean' && (v.owner === null || typeof v.owner === 'string')
const isTemplate = (v: unknown) => isObject(v) && str(v.id, 100) && ['sphere', 'cube', 'cone', 'line'].includes(v.shape as string) &&
  nums(v, 'feet', 'x', 'y', 'angle') && str(v.color, 40) && typeof v.shown === 'boolean'
const isPin = (v: unknown) => isObject(v) && str(v.id, 100) && nums(v, 'x', 'y') && str(v.label, MAP_LIMITS.pinLabel) && typeof v.revealed === 'boolean' &&
  (v.page === null || (isObject(v.page) && typeof v.page.path === 'string' && (v.page.area === 'notes' || v.page.area === 'party')))
const isMap = (v: unknown) => isObject(v) && str(v.id, 100) && str(v.name, MAP_LIMITS.title) && isImage(v.image) &&
  isObject(v.grid) && nums(v.grid, 'size', 'offsetX', 'offsetY', 'feet') && typeof v.grid.show === 'boolean' &&
  isObject(v.fog) && typeof v.fog.on === 'boolean' && typeof v.fog.cells === 'string' &&
  setGrid({ ...v, tokens: [] } as unknown as GameMap, v.grid as unknown as GameMap['grid']) !== null
const isHandout = (v: unknown) => isObject(v) && str(v.id, 100) && str(v.title, MAP_LIMITS.title) && str(v.text, MAP_LIMITS.handoutText) &&
  (v.image === null || isImage(v.image))
const isPlayers = (v: unknown) => isObject(v) && typeof v.shared === 'boolean' && typeof v.move === 'boolean'
function readMap(m: GameMap): GameMap {
  const { players, ...rest } = m
  // a bad players value reads as missing; the map stays
  return { ...rest, tokens: list(m.tokens, isToken), templates: list(m.templates, isTemplate), pins: list(m.pins, isPin), ...(isPlayers(players) ? { players } : {}) }
}
const BLANK: ScreenSetting = { show: { kind: 'blank' }, initiative: false, enemyNames: false }
function readScreen(v: unknown): ScreenSetting {
  if (!isObject(v) || typeof v.initiative !== 'boolean' || typeof v.enemyNames !== 'boolean' || !isObject(v.show)) return { ...BLANK, show: { kind: 'blank' } }
  const s = v.show
  const ok = s.kind === 'blank' || ((s.kind === 'map' || s.kind === 'handout') && typeof s.id === 'string')
  return ok ? (v as unknown as ScreenSetting) : { ...BLANK, show: { kind: 'blank' } }
}

// Entries are passed through as they are, so fields added by a later version survive.
export function readPrep(raw: unknown): DmPrep {
  const r: Raw = isObject(raw) ? raw : {}
  return {
    ...r,
    encounters: list<SavedEncounter>(r.encounters, (e) => has(e, 'string', 'id', 'name') && Array.isArray(e.enemies))
      .map((e) => ({ ...e, enemies: list<Combatant>(e.enemies, isCombatant) })),
    tables: list<RandomTable>(r.tables, (t) => has(t, 'string', 'id', 'name', 'text')),
    scenes: list<Scene>(r.scenes, isScene),
    ...('quests' in r ? { quests: list<Quest>(r.quests, isQuest) } : {}),
    ...('npcs' in r ? { npcs: list<Npc>(r.npcs, (n) => isStory(n, 'name')) } : {}),
    ...('maps' in r ? { maps: list<GameMap>(r.maps, isMap).map(readMap) } : {}),
    ...('handouts' in r ? { handouts: list<Handout>(r.handouts, isHandout) } : {}),
    ...('screen' in r ? { screen: readScreen(r.screen) } : {})
  }
}

// The parts of a scene that can no longer be found, named for the DM. Page keys are `${area}/${path}`.
// Music is checked only when its lists are given (saved link ids and folder song ids).
export function scenePlan(scene: Scene, have: { pages: Set<string>; sounds: Set<string>; encounters: Set<string>; music?: Set<string> }): { missing: string[] } {
  const missing: string[] = []
  if (scene.page && !have.pages.has(`${scene.page.area}/${scene.page.path}`)) missing.push(`page ${scene.page.path}`)
  if (scene.music && have.music && !have.music.has(scene.music.id)) missing.push(`music ${scene.music.name}`)
  for (const l of scene.loops) if (!have.sounds.has(l.id)) missing.push(`sound ${l.name}`)
  if (scene.encounterId && !have.encounters.has(scene.encounterId)) missing.push('the saved fight (deleted)')
  return { missing }
}

// "Goblin ×4, Bugbear"
export function enemySummary(enemies: Combatant[], monsters: Map<string, MonsterStats>): string {
  const counts = new Map<string, number>()
  for (const e of enemies) {
    const name = monsters.get(e.monsterId ?? '')?.name ?? e.name.replace(/ \d+$/, '')
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return [...counts].map(([name, n]) => (n > 1 ? `${name} ×${n}` : name)).join(', ')
}
