// What players get of a shared map: which map is shared, and (later) the view and move rules.
// Pure functions; each returns a new object and never mutates its input.

import type { DmPrep } from './dmPrep'
import { gridDims, isRevealed, moveToken, tokenVisible, type GameMap } from './maps'
import { LIMITS, PICTURE } from '../live/protocol'
import { publicFog, publicMap, type PublicMap } from './screenView'

const withMaps = (prep: DmPrep, f: (m: GameMap) => GameMap): DmPrep => ({ ...prep, maps: (prep.maps ?? []).map(f) })

// One map is shared at a time. Turning it on keeps an earlier `move` choice, else starts with move on.
export function shareMap(prep: DmPrep, mapId: string, on: boolean): DmPrep {
  if (!prep.maps?.some((m) => m.id === mapId)) return prep
  return withMaps(prep, (m) => {
    if (m.id === mapId) return { ...m, players: { shared: on, move: m.players?.move ?? true } }
    return on && m.players ? { ...m, players: { ...m.players, shared: false } } : m
  })
}

export function setPlayersMove(prep: DmPrep, mapId: string, move: boolean): DmPrep {
  if (!prep.maps?.some((m) => m.id === mapId)) return prep
  return withMaps(prep, (m) => (m.id === mapId ? { ...m, players: { shared: m.players?.shared ?? false, move } } : m))
}

export const sharedMap = (prep: DmPrep): GameMap | null => prep.maps?.find((m) => m.players?.shared) ?? null

export { PICTURE }

// The baked picture is current while this string is unchanged; moving a token does not change it.
export function pictureKey(map: GameMap): string {
  const { cols, rows } = gridDims(map)
  const { size, offsetX, offsetY } = map.grid
  return JSON.stringify([map.image.id, size, offsetX, offsetY, map.fog.on, publicFog(map, cols, rows)])
}

export function pictureSize(map: GameMap): { width: number; height: number } {
  const { width, height } = map.image
  const k = Math.min(1, PICTURE.side / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) }
}

// Black rectangles (output pixels) over everything the players must not see. Rounded outwards, so a
// pixel that mixes revealed and fogged source pixels is black.
export function fogRects(map: GameMap, outW: number, outH: number): { x: number; y: number; w: number; h: number }[] {
  if (!map.fog.on) return []
  const { cols, rows } = gridDims(map)
  const { size, offsetX, offsetY } = map.grid
  const sx = outW / map.image.width
  const sy = outH / map.image.height
  const out: { x: number; y: number; w: number; h: number }[] = []
  const add = (x0: number, y0: number, x1: number, y1: number) => {
    const a = Math.max(0, Math.floor(x0))
    const b = Math.max(0, Math.floor(y0))
    const w = Math.min(outW, Math.ceil(x1)) - a
    const h = Math.min(outH, Math.ceil(y1)) - b
    if (w > 0 && h > 0) out.push({ x: a, y: b, w, h })
  }
  if (offsetX > 0) add(0, 0, offsetX * sx, outH)
  if (offsetY > 0) add(0, 0, outW, offsetY * sy)
  for (let r = 0; r < rows; r++) {
    let start = -1
    for (let c = 0; c <= cols; c++) {
      const hidden = c < cols && !isRevealed(map, c, r)
      if (hidden && start < 0) start = c
      if (!hidden && start >= 0) {
        add((offsetX + start * size) * sx, (offsetY + r * size) * sy, (offsetX + c * size) * sx, (offsetY + (r + 1) * size) * sy)
        start = -1
      }
    }
  }
  return out
}

export interface BakedPicture { key: string; id: string; width: number; height: number; data: string }

export interface PlayerMap {
  picture: { id: string; width: number; height: number }
  cols: number
  rows: number
  grid: PublicMap['grid']
  fog: string | null
  canMove: boolean
  tokens: { id: string; label: string; color: string; size: number; col: number; row: number; mine: boolean }[]
  templates: PublicMap['templates']
  pins: PublicMap['pins']
}

const COLOUR = /^#[0-9a-fA-F]{6}$/
const colour = (c: string) => (COLOUR.test(c) ? c : '#8a8a8a')

// Everything a player gets about the map, built field by field from publicMap (never spread).
export function playerMap(prep: DmPrep, pictures: BakedPicture[], characterId: string):
  { kind: 'none' } | { kind: 'wait' } | { kind: 'ready'; map: PlayerMap; picture: BakedPicture } {
  const src = sharedMap(prep)
  const pub = src && publicMap(src)
  if (!src || !pub) return { kind: 'none' }
  const key = pictureKey(src)
  const picture = pictures.find((p) => p.key === key)
  if (!picture) return { kind: 'wait' }
  const owner = (id: string) => src.tokens.find((t) => t.id === id)?.owner
  const map: PlayerMap = {
    picture: { id: picture.id, width: pub.image.width, height: pub.image.height },
    cols: pub.cols,
    rows: pub.rows,
    grid: { size: pub.grid.size, offsetX: pub.grid.offsetX, offsetY: pub.grid.offsetY, show: pub.grid.show, feet: pub.grid.feet },
    fog: pub.fog,
    canMove: src.players?.move === true,
    tokens: pub.tokens.slice(0, LIMITS.mapTokens).map((t) => ({
      id: t.id, label: t.label, color: colour(t.color), size: t.size, col: t.col, row: t.row, mine: owner(t.id) === characterId,
    })),
    templates: pub.templates.slice(0, LIMITS.mapTemplates).map((t) => ({ id: t.id, shape: t.shape, feet: t.feet, x: t.x, y: t.y, angle: t.angle, color: colour(t.color) })),
    pins: pub.pins.slice(0, LIMITS.mapPins).map((p) => ({ id: p.id, label: p.label, x: p.x, y: p.y })),
  }
  return { kind: 'ready', map, picture }
}

export function checkPlayerMove(prep: DmPrep, characterId: string, tokenId: string, col: number, row: number):
  { ok: true; prep: DmPrep } | { ok: false; error: string } {
  const map = sharedMap(prep)
  if (!map) return { ok: false, error: 'No map is shared' }
  if (!map.players?.move) return { ok: false, error: 'The DM has locked movement' }
  const t = map.tokens.find((x) => x.id === tokenId)
  if (!t || t.owner !== characterId || !tokenVisible(map, t)) return { ok: false, error: 'That is not your token' }
  const { cols, rows } = gridDims(map)
  if (!Number.isInteger(col) || !Number.isInteger(row) || col < 0 || row < 0 || col + t.size > cols || row + t.size > rows)
    return { ok: false, error: 'That is off the map' }
  for (let r = row; r < row + t.size; r++)
    for (let c = col; c < col + t.size; c++) if (!isRevealed(map, c, r)) return { ok: false, error: 'You cannot move into the fog' }
  const moved = moveToken(map, tokenId, col, row)
  return { ok: true, prep: { ...prep, maps: (prep.maps ?? []).map((m) => (m === map ? moved : m)) } }
}
