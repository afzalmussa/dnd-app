// What the player screen window is sent: the only route from DM prep to that window. Every output
// object is built field by field from an allow-list, never spread from an input, so a field added
// to a map, token or pin later stays on the DM's PC until it is added here on purpose.

import { cleanText } from '../live/protocol'
import type { DmPrep } from './dmPrep'
import { turnOrder, type EncounterState } from './encounter'
import { gridDims, IMAGE_ID, isRevealed, tokenVisible, type GameMap, type MapImageRef, type Template } from './maps'

export interface InitiativeInput { round: number; rows: { name: string; enemy: boolean; current: boolean }[] }

export interface PublicMap {
  image: MapImageRef
  cols: number
  rows: number
  grid: { size: number; offsetX: number; offsetY: number; show: boolean; feet: number }
  fog: string | null
  tokens: { id: string; label: string; color: string; size: number; col: number; row: number }[]
  templates: Omit<Template, 'shown'>[]
  pins: { id: string; label: string; x: number; y: number }[]
}

export type ScreenContent =
  | { kind: 'blank' }
  | { kind: 'map'; map: PublicMap }
  | { kind: 'handout'; title: string; text: string; image: MapImageRef | null }

export interface ScreenView { initiative: { round: number; rows: { name: string; current: boolean }[] } | null; show: ScreenContent }

const INITIATIVE_ROWS = 60
const NAME_MAX = 100
const ROUND_MAX = 9999

// Turn order with only those who rolled; enemies at 0 HP are left out. No HP, AC or conditions.
export function screenInitiative(state: EncounterState): InitiativeInput {
  const order = turnOrder(state)
  const current = order[state.turn]
  const rows = order
    .filter((c) => c.initiative !== null && (c.player || c.hp > 0))
    .map((c) => ({ name: c.name, enemy: !c.player, current: c === current }))
  return { round: state.round, rows }
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const get = (o: Obj, k: string): unknown => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined)

// The list the Fight tab sends to main; any bad field refuses the whole list.
export function parseInitiative(raw: unknown): InitiativeInput | null {
  if (!isObj(raw)) return null
  const round = get(raw, 'round')
  const list = get(raw, 'rows')
  if (!Number.isInteger(round) || (round as number) < 0 || (round as number) > ROUND_MAX) return null
  if (!Array.isArray(list) || list.length > INITIATIVE_ROWS) return null
  const rows: InitiativeInput['rows'] = []
  for (const r of list) {
    if (!isObj(r)) return null
    const name = cleanText(get(r, 'name'), NAME_MAX)
    const enemy = get(r, 'enemy')
    const current = get(r, 'current')
    if (name === null || typeof enemy !== 'boolean' || typeof current !== 'boolean') return null
    rows.push({ name, enemy, current })
  }
  return { round: round as number, rows }
}

// null for a name the map-image: protocol would refuse anyway
const imageRef = (i: MapImageRef): MapImageRef | null => (IMAGE_ID.test(i.id) ? { id: i.id, width: i.width, height: i.height } : null)

// The revealed-cell bit set, cut to the grid's own bytes; it carries no pixels, only which cells are open.
export function publicFog(map: GameMap, cols: number, rows: number): string | null {
  if (!map.fog.on) return null
  let raw = ''
  try {
    raw = atob(map.fog.cells)
  } catch {
    // bad base64 reads as nothing revealed
  }
  const bits = cols * rows
  const bytes = Array.from(raw.slice(0, Math.ceil(bits / 8)), (ch) => ch.charCodeAt(0))
  // pad bits past the last cell are zeroed, so nothing but cell state is sent
  if (bits % 8 && bytes.length === Math.ceil(bits / 8)) bytes[bytes.length - 1] &= (1 << (bits % 8)) - 1
  return bytes.some((b) => b !== 0) ? btoa(String.fromCharCode(...bytes)) : ''
}

// null when the map's image name is not a stored hash name.
export function publicMap(map: GameMap): PublicMap | null {
  const image = imageRef(map.image)
  if (!image) return null
  const { cols, rows } = gridDims(map)
  const { size, offsetX, offsetY, feet } = map.grid
  const pinCell = (x: number, y: number) =>
    isRevealed(map, Math.floor((x * map.image.width - offsetX) / size), Math.floor((y * map.image.height - offsetY) / size))
  return {
    image,
    cols,
    rows,
    grid: { size, offsetX, offsetY, show: map.grid.show, feet }, // feet: template sizes in cells
    fog: publicFog(map, cols, rows),
    tokens: map.tokens
      .filter((t) => tokenVisible(map, t))
      .map((t) => ({ id: t.id, label: t.label, color: t.color, size: t.size, col: t.col, row: t.row })),
    templates: map.templates
      .filter((t) => t.shown && isRevealed(map, Math.floor(t.x), Math.floor(t.y))) // origin cell must be revealed
      .map((t) => ({ id: t.id, shape: t.shape, feet: t.feet, x: t.x, y: t.y, angle: t.angle, color: t.color })),
    pins: map.pins
      .filter((p) => p.revealed && pinCell(p.x, p.y))
      .map((p) => ({ id: p.id, label: p.label, x: p.x, y: p.y })),
  }
}

function content(prep: DmPrep): ScreenContent {
  const show = prep.screen?.show
  if (show?.kind === 'map') {
    const map = prep.maps?.find((m) => m.id === show.id)
    const pub = map && publicMap(map)
    if (pub) return { kind: 'map', map: pub }
  }
  if (show?.kind === 'handout') {
    const h = prep.handouts?.find((x) => x.id === show.id)
    if (h) return { kind: 'handout', title: h.title, text: h.text, image: h.image ? imageRef(h.image) : null }
  }
  return { kind: 'blank' }
}

export function screenView(prep: DmPrep, initiative: InitiativeInput | null): ScreenView {
  const s = prep.screen
  const order = s?.initiative && initiative
    ? {
        round: initiative.round,
        rows: initiative.rows.map((r) => ({ name: r.enemy && !s.enemyNames ? 'Enemy' : r.name, current: r.current })),
      }
    : null
  return { initiative: order, show: content(prep) }
}
