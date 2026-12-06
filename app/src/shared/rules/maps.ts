// Battle maps: grid, fog of war, tokens, templates and pins. Pure functions; each returns a new
// object and never mutates its input. Token positions change only through moveToken.

export const MAP_LIMITS = {
  cells: 200,
  minCell: 8,
  maxCell: 1000,
  label: 40,
  pinLabel: 60,
  title: 100,
  handoutText: 4000,
  tokenSize: 4,
  templateFeet: 500,
} as const

export const IMAGE_ID = /^[0-9a-f]{64}\.(png|jpg|webp)$/

export interface MapImageRef {
  id: string
  width: number
  height: number
}
export interface Grid {
  size: number
  offsetX: number
  offsetY: number
  show: boolean
  feet: number
}
export interface Token {
  id: string
  label: string
  color: string
  size: number
  col: number
  row: number
  hidden: boolean
  owner: string | null
}
export type TemplateShape = 'sphere' | 'cube' | 'cone' | 'line'
export interface Template {
  id: string
  shape: TemplateShape
  feet: number
  x: number
  y: number
  angle: number
  color: string
  shown: boolean
}
export interface Pin {
  id: string
  x: number
  y: number
  label: string
  page: { area: 'notes' | 'party'; path: string } | null
  revealed: boolean
}
export interface GameMap {
  id: string
  name: string
  image: MapImageRef
  grid: Grid
  fog: { on: boolean; cells: string }
  tokens: Token[]
  templates: Template[]
  pins: Pin[]
  players?: { shared: boolean; move: boolean } // missing = not shared with players
}
export interface Handout {
  id: string
  title: string
  text: string
  image: MapImageRef | null
}

interface Cell {
  col: number
  row: number
}

export function newMap(name: string, image: MapImageRef, id: string): GameMap {
  const size = Math.max(MAP_LIMITS.minCell, Math.ceil(Math.max(image.width, image.height) / 50))
  return {
    id,
    name,
    image,
    grid: { size, offsetX: 0, offsetY: 0, show: true, feet: 5 },
    fog: { on: true, cells: '' },
    tokens: [],
    templates: [],
    pins: [],
  }
}

export function gridDims(map: GameMap): { cols: number; rows: number } {
  const { size, offsetX, offsetY } = map.grid
  return {
    cols: Math.ceil((map.image.width - offsetX) / size),
    rows: Math.ceil((map.image.height - offsetY) / size),
  }
}

function clampToken(t: Token, cols: number, rows: number): Token {
  const col = Math.max(0, Math.min(t.col, cols - t.size))
  const row = Math.max(0, Math.min(t.row, rows - t.size))
  return col === t.col && row === t.row ? t : { ...t, col, row }
}

export function setGrid(map: GameMap, grid: Grid): GameMap | null {
  const { size, offsetX, offsetY, feet } = grid
  if (![size, offsetX, offsetY, feet].every(Number.isFinite)) return null
  if (size < MAP_LIMITS.minCell || size > MAP_LIMITS.maxCell) return null
  if (offsetX < 0 || offsetX > size || offsetY < 0 || offsetY > size) return null
  if (feet <= 0 || feet > MAP_LIMITS.templateFeet) return null
  const next: GameMap = { ...map, grid: { ...grid } }
  const { cols, rows } = gridDims(next)
  if (cols < 1 || rows < 1 || cols > MAP_LIMITS.cells || rows > MAP_LIMITS.cells) return null
  const old = gridDims(map)
  // the cells no longer sit where they did if the count, the size or the offset moved
  const og = map.grid
  const changed = old.cols !== cols || old.rows !== rows || og.size !== size || og.offsetX !== offsetX || og.offsetY !== offsetY
  return {
    ...next,
    fog: changed ? { ...map.fog, cells: '' } : map.fog,
    tokens: map.tokens.map((t) => clampToken(t, cols, rows)),
  }
}

// Fog bit set: bit (row * cols + col), least significant bit first in each byte, base64.
function decode(cells: string, bits: number): Uint8Array {
  const out = new Uint8Array(Math.ceil(bits / 8))
  try {
    const raw = atob(cells)
    for (let i = 0; i < out.length && i < raw.length; i++) out[i] = raw.charCodeAt(i)
  } catch {
    // bad base64 reads as nothing revealed
  }
  return out
}

function encode(bytes: Uint8Array): string {
  if (!bytes.some((b) => b !== 0)) return ''
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s)
}

export function isRevealed(map: GameMap, col: number, row: number): boolean {
  if (!map.fog.on) return true
  const { cols, rows } = gridDims(map)
  if (!Number.isInteger(col) || !Number.isInteger(row)) return false
  if (col < 0 || row < 0 || col >= cols || row >= rows) return false
  const bytes = decode(map.fog.cells, cols * rows)
  const i = row * cols + col
  return (bytes[i >> 3] & (1 << (i & 7))) !== 0
}

export function setRevealed(map: GameMap, a: Cell, b: Cell, on: boolean): GameMap {
  const { cols, rows } = gridDims(map)
  const bytes = decode(map.fog.cells, cols * rows)
  const c0 = Math.max(0, Math.floor(Math.min(a.col, b.col)))
  const c1 = Math.min(cols - 1, Math.floor(Math.max(a.col, b.col)))
  const r0 = Math.max(0, Math.floor(Math.min(a.row, b.row)))
  const r1 = Math.min(rows - 1, Math.floor(Math.max(a.row, b.row)))
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const i = r * cols + c
      if (on) bytes[i >> 3] |= 1 << (i & 7)
      else bytes[i >> 3] &= ~(1 << (i & 7))
    }
  }
  return { ...map, fog: { ...map.fog, cells: encode(bytes) } }
}

export function revealAll(map: GameMap, on: boolean): GameMap {
  const { cols, rows } = gridDims(map)
  return setRevealed({ ...map, fog: { ...map.fog, cells: '' } }, { col: 0, row: 0 }, { col: cols - 1, row: rows - 1 }, on)
}

export function addToken(map: GameMap, token: Token): GameMap {
  const { cols, rows } = gridDims(map)
  return { ...map, tokens: [...map.tokens, clampToken(token, cols, rows)] }
}

export function removeToken(map: GameMap, tokenId: string): GameMap {
  return { ...map, tokens: map.tokens.filter((t) => t.id !== tokenId) }
}

export function editToken(map: GameMap, tokenId: string, change: Partial<Omit<Token, 'id' | 'col' | 'row'>>): GameMap {
  const { cols, rows } = gridDims(map)
  // a bigger token is pulled back inside the grid
  return { ...map, tokens: map.tokens.map((t) => (t.id === tokenId ? clampToken({ ...t, ...change }, cols, rows) : t)) }
}

export function moveToken(map: GameMap, tokenId: string, col: number, row: number): GameMap {
  const t = map.tokens.find((x) => x.id === tokenId)
  if (!t || !Number.isFinite(col) || !Number.isFinite(row)) return map
  const { cols, rows } = gridDims(map)
  const moved = clampToken({ ...t, col: Math.round(col), row: Math.round(row) }, cols, rows)
  if (moved.col === t.col && moved.row === t.row) return map
  return { ...map, tokens: map.tokens.map((x) => (x === t ? moved : x)) }
}

export function tokenVisible(map: GameMap, t: Token): boolean {
  if (t.hidden) return false
  if (!map.fog.on) return true
  for (let r = t.row; r < t.row + t.size; r++)
    for (let c = t.col; c < t.col + t.size; c++) if (isRevealed(map, c, r)) return true
  return false
}

export function distanceFt(map: GameMap, a: Cell, b: Cell): number {
  return Math.max(Math.abs(a.col - b.col), Math.abs(a.row - b.row)) * map.grid.feet
}

const EPS = 1e-9

export function templateCells(map: GameMap, t: Template): Cell[] {
  const { cols, rows } = gridDims(map)
  const R = t.feet / map.grid.feet
  const out: Cell[] = []
  if (!(R > 0) || !Number.isFinite(R) || !Number.isFinite(t.x) || !Number.isFinite(t.y)) return out
  const deg = t.shape === 'cube' ? Math.round(t.angle / 90) * 90 : t.angle
  const rad = (deg * Math.PI) / 180
  // cos/sin of multiples of 90 must be exact so cube edges land on cell boundaries
  const ux = Math.abs(Math.cos(rad)) < EPS ? 0 : Math.cos(rad)
  const uy = Math.abs(Math.sin(rad)) < EPS ? 0 : Math.sin(rad)
  // only scan cells the shape can reach
  const c0 = Math.max(0, Math.floor(t.x - R) - 1)
  const c1 = Math.min(cols - 1, Math.ceil(t.x + R) + 1)
  const r0 = Math.max(0, Math.floor(t.y - R) - 1)
  const r1 = Math.min(rows - 1, Math.ceil(t.y + R) + 1)
  for (let row = r0; row <= r1; row++) {
    for (let col = c0; col <= c1; col++) {
      const dx = col + 0.5 - t.x
      const dy = row + 0.5 - t.y
      const along = dx * ux + dy * uy
      const across = Math.abs(-dx * uy + dy * ux)
      let inside: boolean
      if (t.shape === 'sphere') inside = Math.hypot(dx, dy) <= R + EPS
      else if (t.shape === 'cube') inside = along >= -EPS && along <= R + EPS && across <= R / 2 + EPS
      else if (t.shape === 'line') inside = along >= -EPS && along <= R + EPS && across <= 0.5 + EPS
      else inside = along > EPS && along <= R + EPS && across <= along / 2 + EPS
      if (inside) out.push({ col, row })
    }
  }
  return out
}

export function addPin(map: GameMap, pin: Pin): GameMap {
  return { ...map, pins: [...map.pins, pin] }
}
export function editPin(map: GameMap, pinId: string, change: Partial<Omit<Pin, 'id'>>): GameMap {
  return { ...map, pins: map.pins.map((p) => (p.id === pinId ? { ...p, ...change, id: p.id } : p)) }
}
export function removePin(map: GameMap, pinId: string): GameMap {
  return { ...map, pins: map.pins.filter((p) => p.id !== pinId) }
}
export function addTemplate(map: GameMap, template: Template): GameMap {
  return { ...map, templates: [...map.templates, template] }
}
export function editTemplate(map: GameMap, templateId: string, change: Partial<Omit<Template, 'id'>>): GameMap {
  return { ...map, templates: map.templates.map((x) => (x.id === templateId ? { ...x, ...change, id: x.id } : x)) }
}
export function removeTemplate(map: GameMap, templateId: string): GameMap {
  return { ...map, templates: map.templates.filter((x) => x.id !== templateId) }
}
