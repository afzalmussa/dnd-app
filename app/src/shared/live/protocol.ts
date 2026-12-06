// Live table wire format. Every message crossing the network (either way) goes through these
// validators: each builds a new object from known keys only and returns null on any bad field.
// They must never throw, whatever the input.
import type { Coins } from '../schema/character'
import { MAP_LIMITS } from '../rules/maps'
import type { PlayerMap } from '../rules/playerMap'

export const PROTOCOL = 2
export const DEFAULT_PORT = 47474
// The baked map picture players get; here so this file needs no value import from the rules (they import this one).
export const PICTURE = { side: 3072, bytes: 5 * 1024 * 1024 } as const
export const LIMITS = {
  joinBody: 1024,
  sendBody: 16384,
  event: 8388608, // fits the largest view the other limits allow (3-byte chars)
  reply: 16384,
  name: 100,
  text: 2000,
  condition: 40,
  id: 100,
  quantity: 999,
  weight: 1000,
  coins: 1000000,
  stash: 200,
  quests: 100,
  npcs: 200,
  players: 10,
  ackIds: 50,
  mapTokens: 200,
  mapTemplates: 100,
  mapPins: 200,
  movesPerSecond: 5,
} as const

export interface ItemGift { name: string; quantity: number; weight: number; notes: string; itemId: string | null }
export type GiftContent =
  | { kind: 'item'; item: ItemGift }
  | { kind: 'coins'; coins: Coins }
  | { kind: 'condition'; condition: string }
export type Gift = GiftContent & { id: string }
export interface StashItem extends ItemGift { id: string }
export type QuestStatus = 'active' | 'done' | 'failed'
export interface PlayerView {
  you: string
  players: string[]
  stash: { items: StashItem[]; coins: Coins }
  quests: { id: string; title: string; status: QuestStatus; text: string }[]
  npcs: { id: string; name: string; text: string }[]
}
export type ServerMessage =
  | { type: 'view'; view: PlayerView }
  | { type: 'gift'; gift: Gift }
  | { type: 'bye'; reason: string }
  | { type: 'picture'; hash: string; width: number; height: number; data: string }
  | { type: 'map'; map: PlayerMap | null }
export type ClientMessage =
  | { type: 'ack'; giftIds: string[] }
  | { type: 'claim'; stashItemId: string }
  | { type: 'leave' }
  | { type: 'move'; tokenId: string; col: number; row: number }
export interface JoinRequest { protocol: number; code: string; characterId: string }

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
// Own keys only, so a missing field never falls through to Object.prototype.
const get = (o: Obj, k: string): unknown => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined)
const intIn = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max

// C0 controls except tab (09) and newline (0A), and DEL.
const CONTROLS = /[\u0000-\u0008\u000b-\u001f\u007f]/g

export function cleanText(v: unknown, max: number): string | null {
  return typeof v === 'string' && v.length <= max ? v.replace(CONTROLS, '') : null
}
const nonEmpty = (v: unknown, max: number): string | null => {
  const s = cleanText(v, max)
  return s ? s : null
}
const id = (v: unknown) => nonEmpty(v, LIMITS.id)

/** Each element through `parse`; null if not an array, too long, or any element is bad. */
function list<T>(v: unknown, max: number, parse: (x: unknown) => T | null): T[] | null {
  if (!Array.isArray(v) || v.length > max) return null
  const out: T[] = []
  for (const x of v) {
    const p = parse(x)
    if (p === null) return null
    out.push(p)
  }
  return out
}

function parseCoins(v: unknown): Coins | null {
  if (!isObj(v)) return null
  const c = { cp: get(v, 'cp'), sp: get(v, 'sp'), ep: get(v, 'ep'), gp: get(v, 'gp'), pp: get(v, 'pp') }
  return Object.values(c).every((n) => intIn(n, 0, LIMITS.coins)) ? (c as Coins) : null
}

function parseItem(v: unknown): ItemGift | null {
  if (!isObj(v)) return null
  const name = nonEmpty(get(v, 'name'), LIMITS.name)
  const quantity = get(v, 'quantity')
  const weight = get(v, 'weight')
  const notes = cleanText(get(v, 'notes'), LIMITS.text)
  const rawItemId = get(v, 'itemId')
  const itemId = rawItemId === null ? null : id(rawItemId)
  if (name === null || notes === null || (rawItemId !== null && itemId === null)) return null
  if (!intIn(quantity, 1, LIMITS.quantity)) return null
  if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0 || weight > LIMITS.weight) return null
  return { name, quantity, weight, notes, itemId }
}

function parseStashItem(v: unknown): StashItem | null {
  const item = parseItem(v)
  const itemKey = isObj(v) ? id(get(v, 'id')) : null
  return item && itemKey ? { id: itemKey, ...item } : null
}

export function parseGiftContent(raw: unknown): GiftContent | null {
  if (!isObj(raw)) return null
  switch (get(raw, 'kind')) {
    case 'item': {
      const item = parseItem(get(raw, 'item'))
      return item && { kind: 'item', item }
    }
    case 'coins': {
      const coins = parseCoins(get(raw, 'coins'))
      return coins && { kind: 'coins', coins }
    }
    case 'condition': {
      const condition = nonEmpty(get(raw, 'condition'), LIMITS.condition)
      return condition === null ? null : { kind: 'condition', condition }
    }
    default:
      return null
  }
}

function parseGift(raw: unknown): Gift | null {
  const content = parseGiftContent(raw)
  const giftId = isObj(raw) ? id(get(raw, 'id')) : null
  return content && giftId ? { ...content, id: giftId } : null
}

const STATUSES: readonly unknown[] = ['active', 'done', 'failed']

function parseQuest(v: unknown): PlayerView['quests'][number] | null {
  if (!isObj(v)) return null
  const questId = id(get(v, 'id'))
  const title = nonEmpty(get(v, 'title'), LIMITS.name)
  const status = get(v, 'status')
  const text = cleanText(get(v, 'text'), LIMITS.text)
  if (questId === null || title === null || text === null || !STATUSES.includes(status)) return null
  return { id: questId, title, status: status as QuestStatus, text }
}

function parseNpc(v: unknown): PlayerView['npcs'][number] | null {
  if (!isObj(v)) return null
  const npcId = id(get(v, 'id'))
  const name = nonEmpty(get(v, 'name'), LIMITS.name)
  const text = cleanText(get(v, 'text'), LIMITS.text)
  return npcId === null || name === null || text === null ? null : { id: npcId, name, text }
}

function parseView(v: unknown): PlayerView | null {
  if (!isObj(v)) return null
  const you = nonEmpty(get(v, 'you'), LIMITS.name)
  const players = list(get(v, 'players'), LIMITS.players, (x) => nonEmpty(x, LIMITS.name))
  const rawStash = get(v, 'stash')
  const items = isObj(rawStash) ? list(get(rawStash, 'items'), LIMITS.stash, parseStashItem) : null
  const coins = isObj(rawStash) ? parseCoins(get(rawStash, 'coins')) : null
  const quests = list(get(v, 'quests'), LIMITS.quests, parseQuest)
  const npcs = list(get(v, 'npcs'), LIMITS.npcs, parseNpc)
  if (you === null || !players || !items || !coins || !quests || !npcs) return null
  return { you, players, stash: { items, coins }, quests, npcs }
}

const HEX_COLOUR = /^#[0-9a-fA-F]{6}$/
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/
const MAX_PICTURE_B64 = Math.ceil(PICTURE.bytes / 3) * 4
const MAX_FOG_B64 = 200000
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const colourOf = (v: unknown): string | null => (typeof v === 'string' && HEX_COLOUR.test(v) ? v : null)

function parseMapToken(v: unknown): PlayerMap['tokens'][number] | null {
  if (!isObj(v)) return null
  const tid = id(get(v, 'id'))
  const label = cleanText(get(v, 'label'), MAP_LIMITS.label)
  const color = colourOf(get(v, 'color'))
  const size = get(v, 'size')
  const col = get(v, 'col')
  const row = get(v, 'row')
  const mine = get(v, 'mine')
  if (tid === null || label === null || color === null || typeof mine !== 'boolean') return null
  if (!intIn(size, 1, 20) || !intIn(col, 0, 199) || !intIn(row, 0, 199)) return null
  return { id: tid, label, color, size, col, row, mine }
}

const SHAPES: readonly unknown[] = ['sphere', 'cube', 'cone', 'line']

function parseMapTemplate(v: unknown): PlayerMap['templates'][number] | null {
  if (!isObj(v)) return null
  const tid = id(get(v, 'id'))
  const shape = get(v, 'shape')
  const color = colourOf(get(v, 'color'))
  const feet = get(v, 'feet')
  const x = get(v, 'x')
  const y = get(v, 'y')
  const angle = get(v, 'angle')
  if (tid === null || color === null || !SHAPES.includes(shape) || !num(feet) || !num(x) || !num(y) || !num(angle)) return null
  return { id: tid, shape: shape as PlayerMap['templates'][number]['shape'], feet, x, y, angle, color }
}

function parseMapPin(v: unknown): PlayerMap['pins'][number] | null {
  if (!isObj(v)) return null
  const pid = id(get(v, 'id'))
  const label = cleanText(get(v, 'label'), MAP_LIMITS.pinLabel)
  const x = get(v, 'x')
  const y = get(v, 'y')
  return pid === null || label === null || !num(x) || !num(y) ? null : { id: pid, label, x, y }
}

function parsePlayerMap(v: unknown): PlayerMap | null {
  if (!isObj(v)) return null
  const pic = get(v, 'picture')
  const g = get(v, 'grid')
  if (!isObj(pic) || !isObj(g)) return null
  const picId = id(get(pic, 'id'))
  const width = get(pic, 'width')
  const height = get(pic, 'height')
  const cols = get(v, 'cols')
  const rows = get(v, 'rows')
  const fog = get(v, 'fog')
  const canMove = get(v, 'canMove')
  const size = get(g, 'size')
  const offsetX = get(g, 'offsetX')
  const offsetY = get(g, 'offsetY')
  const show = get(g, 'show')
  const feet = get(g, 'feet')
  const tokens = list(get(v, 'tokens'), LIMITS.mapTokens, parseMapToken)
  const templates = list(get(v, 'templates'), LIMITS.mapTemplates, parseMapTemplate)
  const pins = list(get(v, 'pins'), LIMITS.mapPins, parseMapPin)
  if (picId === null || !tokens || !templates || !pins) return null
  if (!intIn(width, 1, 100000) || !intIn(height, 1, 100000) || !intIn(cols, 1, 10000) || !intIn(rows, 1, 10000)) return null
  if (!num(size) || !num(offsetX) || !num(offsetY) || !num(feet) || typeof show !== 'boolean' || typeof canMove !== 'boolean') return null
  if (fog !== null && !(typeof fog === 'string' && fog.length <= MAX_FOG_B64 && BASE64.test(fog))) return null
  return {
    picture: { id: picId, width, height }, cols, rows, grid: { size, offsetX, offsetY, show, feet }, fog: fog as string | null,
    canMove, tokens, templates, pins,
  }
}

export function parseServerMessage(raw: unknown): ServerMessage | null {
  if (!isObj(raw)) return null
  switch (get(raw, 'type')) {
    case 'view': {
      const view = parseView(get(raw, 'view'))
      return view && { type: 'view', view }
    }
    case 'gift': {
      const gift = parseGift(get(raw, 'gift'))
      return gift && { type: 'gift', gift }
    }
    case 'bye': {
      const reason = cleanText(get(raw, 'reason'), LIMITS.text)
      return reason === null ? null : { type: 'bye', reason }
    }
    case 'picture': {
      const hash = get(raw, 'hash')
      const width = get(raw, 'width')
      const height = get(raw, 'height')
      const data = get(raw, 'data')
      if (typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash) || !intIn(width, 1, PICTURE.side) || !intIn(height, 1, PICTURE.side)) return null
      if (typeof data !== 'string' || data.length > MAX_PICTURE_B64 || !BASE64.test(data)) return null
      return { type: 'picture', hash, width, height, data }
    }
    case 'map': {
      const m = get(raw, 'map')
      if (m === null) return { type: 'map', map: null }
      const map = parsePlayerMap(m)
      return map && { type: 'map', map }
    }
    default:
      return null // unknown types are ignored
  }
}

export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (!isObj(raw)) return null
  switch (get(raw, 'type')) {
    case 'ack': {
      const giftIds = list(get(raw, 'giftIds'), LIMITS.ackIds, id)
      return giftIds && { type: 'ack', giftIds }
    }
    case 'claim': {
      const stashItemId = id(get(raw, 'stashItemId'))
      return stashItemId === null ? null : { type: 'claim', stashItemId }
    }
    case 'leave':
      return { type: 'leave' }
    case 'move': {
      const tokenId = id(get(raw, 'tokenId'))
      const col = get(raw, 'col')
      const row = get(raw, 'row')
      return tokenId === null || !intIn(col, 0, 199) || !intIn(row, 0, 199) ? null : { type: 'move', tokenId, col, row }
    }
    default:
      return null
  }
}

export function parseJoin(raw: unknown): JoinRequest | null {
  if (!isObj(raw)) return null
  const protocol = get(raw, 'protocol')
  const code = nonEmpty(get(raw, 'code'), LIMITS.name)
  const characterId = id(get(raw, 'characterId'))
  // Any integer protocol is accepted here so the server can answer a mismatch with a clear message.
  if (!intIn(protocol, 0, Number.MAX_SAFE_INTEGER) || code === null || characterId === null) return null
  return { protocol, code, characterId }
}

/** Dotted-decimal IPv4 octets, or null. No leading zeros (some parsers read them as octal). */
function ipv4(s: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s)
  if (!m) return null
  const parts = m.slice(1)
  if (parts.some((p) => p.length > 1 && p[0] === '0')) return null
  const n = parts.map(Number)
  return n.every((x) => x <= 255) ? n : null
}

function privateV4(s: string): boolean {
  const n = ipv4(s)
  if (!n) return false
  const [a, b] = n
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)
}

/** Loopback, private or link-local (IPv4, IPv6, or IPv4-mapped IPv6). */
export function isPrivateAddress(ip: string): boolean {
  const s = ip.includes(':') ? ip.toLowerCase().replace(/%.*$/, '') : ip // drop an IPv6 zone id
  if (s.startsWith('::ffff:')) return privateV4(s.slice(7))
  if (!s.includes(':')) return privateV4(s)
  if (!/^[0-9a-f:]+$/.test(s)) return false
  if (s === '::1' || s === '0:0:0:0:0:0:0:1') return true
  const first = s.split(':')[0]
  if (first.length === 0 || first.length > 4) return false
  const h = parseInt(first, 16)
  return (h & 0xfe00) === 0xfc00 || (h & 0xffc0) === 0xfe80
}

/** What a player types as the DM's address: a private IPv4 literal with an optional port. No host names. */
export function parseHostInput(text: string): { host: string; port: number } | null {
  const m = /^([\d.]+)(?::(\d{1,5}))?$/.exec(text.trim())
  if (!m || !privateV4(m[1])) return null
  const port = m[2] === undefined ? DEFAULT_PORT : Number(m[2])
  return port >= 1 && port <= 65535 ? { host: m[1], port } : null
}

export function normalizeCode(text: string): string {
  return text.replace(/[-\s]/g, '').toUpperCase()
}
