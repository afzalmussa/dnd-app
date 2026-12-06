// The party's shared stash, gifts from the DM to a sheet, and what players get to see.
// Used on both sides of the live link; every op returns new data and leaves its input alone.

import { newId } from '../character'
import { cleanText, LIMITS, parseGiftContent, parseServerMessage, type Gift, type GiftContent, type ItemGift, type PlayerView, type QuestStatus, type StashItem } from '../live/protocol'
import type { CharacterFile, Coins } from '../schema/character'
import type { DmPrep } from './dmPrep'

export type GiftRecord = Gift & { characterId: string; status: 'pending' | 'delivered'; at: number; from: 'dm' | 'claim' }
export interface LiveData { stash: { items: StashItem[]; coins: Coins }; gifts: GiftRecord[] }

const DENOMINATIONS = ['cp', 'sp', 'ep', 'gp', 'pp'] as const
const KEEP_DELIVERED = 100
const REMEMBERED_GIFTS = 200 // ids a sheet keeps in liveGifts

const noCoins = (): Coins => ({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 })
const eachCoin = (f: (k: keyof Coins) => number): Coins => Object.fromEntries(DENOMINATIONS.map((k) => [k, f(k)])) as unknown as Coins

export const emptyLive = (): LiveData => ({ stash: { items: [], coins: noCoins() }, gifts: [] })

type Raw = Record<string, unknown>
const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v)
// An id the other side gets back unchanged.
const usableId = (v: unknown): v is string => typeof v === 'string' && v !== '' && cleanText(v, LIMITS.id) === v
const isStashItem = (v: unknown): v is StashItem => isObject(v) && usableId(v.id) && parseGiftContent({ kind: 'item', item: v }) !== null
const isGiftRecord = (v: unknown): v is GiftRecord => isObject(v) && usableId(v.id) && usableId(v.characterId) &&
  (v.status === 'pending' || v.status === 'delivered') && (v.from === 'dm' || v.from === 'claim') && Number.isFinite(v.at) &&
  parseServerMessage({ type: 'gift', gift: v }) !== null

// Entries are passed through as they are, so fields added by a later version survive.
export function readLive(raw: unknown): LiveData {
  const r: Raw = isObject(raw) ? raw : {}
  const stash: Raw = isObject(r.stash) ? r.stash : {}
  const coins: Raw = isObject(stash.coins) ? stash.coins : {}
  const amount = (n: unknown) => (Number.isSafeInteger(n) && (n as number) >= 0 ? (n as number) : 0)
  return {
    ...r,
    stash: {
      ...stash,
      items: Array.isArray(stash.items) ? stash.items.filter(isStashItem) : [],
      coins: { ...coins, ...eachCoin((k) => amount(coins[k])) }
    },
    gifts: Array.isArray(r.gifts) ? r.gifts.filter(isGiftRecord) : []
  }
}

// Old delivered records go; a pending one never does.
function trim(d: LiveData): LiveData {
  let extra = d.gifts.filter((g) => g.status === 'delivered').length - KEEP_DELIVERED
  return extra > 0 ? { ...d, gifts: d.gifts.filter((g) => g.status === 'pending' || extra-- <= 0) } : d
}

export function splitCoins(coins: Coins, ways: number): { share: Coins; left: Coins } {
  const share = eachCoin((k) => (ways > 0 ? Math.floor(coins[k] / ways) : 0))
  return { share, left: { ...coins, ...eachCoin((k) => coins[k] - share[k] * Math.max(ways, 0)) } }
}

// Throws rather than keeping something the file or the link would drop later.
function checked(content: unknown): GiftContent {
  const ok = parseGiftContent(content)
  if (!ok) throw new Error('That cannot be sent: check the name, the amounts and the lengths.')
  return ok
}

export function stashAdd(d: LiveData, add: { item: ItemGift } | { coins: Coins }, id: string): LiveData {
  if ('item' in add) {
    const { item } = checked({ kind: 'item', item: add.item }) as { item: ItemGift }
    if (d.stash.items.length >= LIMITS.stash) throw new Error(`The stash is full (${LIMITS.stash} items).`)
    return trim({ ...d, stash: { ...d.stash, items: [...d.stash.items, { id, ...item }] } })
  }
  const { coins } = checked({ kind: 'coins', coins: add.coins }) as { coins: Coins }
  const sum = eachCoin((k) => d.stash.coins[k] + coins[k])
  if (DENOMINATIONS.some((k) => sum[k] > LIMITS.coins)) throw new Error(`The stash holds at most ${LIMITS.coins} of each coin.`)
  return trim({ ...d, stash: { ...d.stash, coins: { ...d.stash.coins, ...sum } } })
}

// Only the first row with the id, so a hand-edited file with a repeated id loses nothing extra.
function withoutRow(d: LiveData, stashItemId: string): LiveData {
  const at = d.stash.items.findIndex((i) => i.id === stashItemId)
  return { ...d, stash: { ...d.stash, items: d.stash.items.filter((_, i) => i !== at) } }
}

export const stashRemove = (d: LiveData, stashItemId: string): LiveData => trim(withoutRow(d, stashItemId))

function addGift(d: LiveData, characterId: string, content: GiftContent, id: string, at: number, from: GiftRecord['from']): LiveData {
  if (!usableId(id) || !usableId(characterId)) throw new Error('A gift needs a character.')
  return trim({ ...d, gifts: [...d.gifts, { ...checked(content), id, characterId, status: 'pending', at, from }] })
}

export const sendGift = (d: LiveData, characterId: string, content: GiftContent, id: string, at: number): LiveData =>
  addGift(d, characterId, content, id, at, 'dm')

export function splitToParty(d: LiveData, characterIds: string[], newId: () => string, at: number): LiveData {
  const party = [...new Set(characterIds)]
  const { share, left } = splitCoins(d.stash.coins, party.length)
  if (DENOMINATIONS.every((k) => share[k] === 0)) return trim(d)
  return party.reduce((next, who) => sendGift(next, who, { kind: 'coins', coins: share }, newId(), at),
    { ...d, stash: { ...d.stash, coins: left } })
}

export function claimItem(d: LiveData, stashItemId: string, characterId: string, id: string, at: number): LiveData | null {
  const row = d.stash.items.find((i) => i.id === stashItemId)
  return row ? addGift(withoutRow(d, stashItemId), characterId, checked({ kind: 'item', item: row }), id, at, 'claim') : null
}

export function markDelivered(d: LiveData, characterId: string, giftIds: string[]): LiveData {
  return trim({
    ...d,
    gifts: d.gifts.map((g) => (g.characterId === characterId && g.status === 'pending' && giftIds.includes(g.id) ? { ...g, status: 'delivered' } : g))
  })
}

export const forgetGift = (d: LiveData, giftId: string): LiveData => trim({ ...d, gifts: d.gifts.filter((g) => g.id !== giftId) })

// No more at once than a sheet remembers, so a resend is never applied twice; the rest follow the acks.
export function pendingFor(d: LiveData, characterId: string): Gift[] {
  return d.gifts.filter((g) => g.characterId === characterId && g.status === 'pending')
    .slice(0, REMEMBERED_GIFTS)
    .map((g) => ({ id: g.id, ...checked(g) }))
}

// Applies a gift to a sheet draft, once. False (and no change) if the sheet already has it.
export function applyGift(c: CharacterFile, gift: Gift): boolean {
  const had = c.liveGifts ?? []
  if (had.includes(gift.id)) return false
  if (gift.kind === 'item') {
    c.inventory.push({ ...gift.item, id: newId(), equipped: false, attuned: false })
  } else if (gift.kind === 'coins') {
    for (const k of DENOMINATIONS) if (gift.coins[k] > 0) c.coins[k] = (Number(c.coins[k]) || 0) + gift.coins[k]
  } else if (!c.state.conditions.includes(gift.condition)) {
    c.state.conditions.push(gift.condition)
  }
  c.liveGifts = [...had, gift.id].slice(-REMEMBERED_GIFTS)
  return true
}

// Puts `after` (a result worked out from `before`) onto a draft, keeping gifts that landed on the draft in between.
export function assignKeepingGifts(draft: CharacterFile, before: CharacterFile, after: CharacterFile): void {
  const gifts = (draft.liveGifts ?? []).filter((id) => !(before.liveGifts ?? []).includes(id))
  if (!gifts.length) { Object.assign(draft, after); return }
  const items = draft.inventory.filter((i) => !before.inventory.some((b) => b.id === i.id))
  const delta = DENOMINATIONS.map((k) => (Number(draft.coins[k]) || 0) - (Number(before.coins[k]) || 0))
  const conditions = draft.state.conditions.filter((x) => !before.state.conditions.includes(x))
  Object.assign(draft, structuredClone(after))
  draft.inventory.push(...items)
  DENOMINATIONS.forEach((k, i) => { draft.coins[k] = (Number(draft.coins[k]) || 0) + delta[i] })
  for (const x of conditions) if (!draft.state.conditions.includes(x)) draft.state.conditions.push(x)
  draft.liveGifts = [...(after.liveGifts ?? []), ...gifts].slice(-REMEMBERED_GIFTS)
}

// The player's app refuses a whole view over one bad string, so everything is cut to fit.
const cut = (v: unknown, max: number): string => (typeof v === 'string' ? cleanText(v.slice(0, max), max)! : '')
const label = (v: unknown, blank: string): string => cut(v, LIMITS.name).trim() || blank
const QUEST_ORDER: Record<QuestStatus, number> = { active: 0, done: 1, failed: 2 }

// The only thing built for players. Fields are picked one by one: nothing else of the prep or live file goes out.
export function playerView(prep: DmPrep, live: LiveData, you: string, players: string[]): PlayerView {
  return {
    you: label(you, '(unnamed)'),
    players: players.slice(0, LIMITS.players).map((p) => label(p, '(unnamed)')),
    stash: {
      items: live.stash.items.filter(isStashItem).slice(0, LIMITS.stash)
        .map((i) => ({ id: i.id, ...(checked({ kind: 'item', item: i }) as { item: ItemGift }).item })),
      coins: eachCoin((k) => Math.min(live.stash.coins[k], LIMITS.coins))
    },
    quests: (prep.quests ?? []).filter((q) => q.revealed === true && usableId(q.id) && Object.hasOwn(QUEST_ORDER, q.status))
      .sort((a, b) => QUEST_ORDER[a.status] - QUEST_ORDER[b.status])
      .slice(0, LIMITS.quests)
      .map((q) => ({ id: q.id, title: label(q.title, '(untitled quest)'), status: q.status, text: cut(q.text, LIMITS.text) })),
    npcs: (prep.npcs ?? []).filter((p) => p.revealed === true && usableId(p.id))
      .map((p) => ({ id: p.id, name: label(p.name, '(unnamed NPC)'), text: cut(p.text, LIMITS.text) }))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, LIMITS.npcs)
  }
}
