import { describe, expect, it } from 'vitest'
import { createBlankCharacter } from '../../src/shared/character'
import { LIMITS, parseServerMessage, type Gift, type ItemGift, type PlayerView } from '../../src/shared/live/protocol'
import { emptyPrep, type DmPrep } from '../../src/shared/rules/dmPrep'
import {
  applyGift, assignKeepingGifts, claimItem, emptyLive, forgetGift, markDelivered, pendingFor, playerView, readLive,
  sendGift, splitCoins, splitToParty, stashAdd, stashRemove, type LiveData
} from '../../src/shared/rules/partyLoot'
import type { Coins } from '../../src/shared/schema/character'

const coins = (c: Partial<Coins> = {}): Coins => ({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0, ...c })
const rope: ItemGift = { name: 'Glimmer Rope', quantity: 2, weight: 3, notes: 'hums', itemId: null }
const withCoins = (c: Partial<Coins>): LiveData => stashAdd(emptyLive(), { coins: coins(c) }, 'x')
const accepted = (view: PlayerView) => parseServerMessage({ type: 'view', view })
let n = 0
const ids = () => `id${++n}`

describe('splitting coins', () => {
  it('divides each denomination, rounded down, and keeps the rest', () => {
    expect(splitCoins(coins({ cp: 5, gp: 7, pp: 1 }), 2)).toEqual({ share: coins({ cp: 2, gp: 3 }), left: coins({ cp: 1, gp: 1, pp: 1 }) })
    expect(splitCoins(coins({ gp: 7 }), 0)).toEqual({ share: coins(), left: coins({ gp: 7 }) })
  })

  it('gives each character a coins gift and keeps the remainder', () => {
    const d = splitToParty(withCoins({ gp: 7, sp: 4 }), ['a', 'b', 'a'], ids, 5)
    expect(d.gifts.map((g) => [g.characterId, g.status, g.kind === 'coins' && g.coins])).toEqual([
      ['a', 'pending', coins({ gp: 3, sp: 2 })], ['b', 'pending', coins({ gp: 3, sp: 2 })]
    ])
    expect(d.stash.coins).toEqual(coins({ gp: 1 }))
  })

  it('makes no gifts when every share is nothing', () => {
    const d = splitToParty(withCoins({ gp: 3 }), ['a', 'b', 'c', 'd', 'e'], ids, 5)
    expect(d.gifts).toEqual([])
    expect(d.stash.coins).toEqual(coins({ gp: 3 }))
  })
})

describe('the stash', () => {
  it('refuses what does not fit instead of dropping it', () => {
    const rich = withCoins({ gp: LIMITS.coins })
    expect(() => stashAdd(rich, { coins: coins({ gp: 1 }) }, 'y')).toThrow()
    let full = emptyLive()
    for (let i = 0; i < LIMITS.stash; i++) full = stashAdd(full, { item: rope }, `r${i}`)
    expect(() => stashAdd(full, { item: rope }, 'over')).toThrow()
    expect(() => stashAdd(emptyLive(), { item: { ...rope, name: '' } }, 'y')).toThrow()
    expect(() => sendGift(emptyLive(), 'a', { kind: 'coins', coins: coins({ gp: -1 }) }, 'g', 1)).toThrow()
  })

  it('moves a claimed row into one gift, once', () => {
    const d = stashAdd(emptyLive(), { item: rope }, 's1')
    const first = claimItem(d, 's1', 'a', 'g1', 9)!
    expect(first.stash.items).toEqual([])
    expect(pendingFor(first, 'a')).toEqual([{ id: 'g1', kind: 'item', item: rope }])
    expect(first.gifts[0].from).toBe('claim')
    expect(claimItem(first, 's1', 'b', 'g2', 10)).toBeNull()
    expect(stashRemove(d, 's1').stash.items).toEqual([])
  })

  it('takes only one of two rows that share an id', () => {
    const d = readLive({ stash: { items: [{ id: 's', ...rope }, { id: 's', ...rope }] } })
    expect(claimItem(d, 's', 'a', 'g', 1)!.stash.items).toHaveLength(1)
    expect(stashRemove(d, 's').stash.items).toHaveLength(1)
  })
})

describe('gift records', () => {
  const gift = { kind: 'condition' as const, condition: 'Poisoned' }

  it('marks only that character\'s pending gifts, and forgets one', () => {
    const d = sendGift(sendGift(emptyLive(), 'a', gift, 'ga', 1), 'b', gift, 'gb', 2)
    const after = markDelivered(d, 'a', ['ga', 'gb'])
    expect(after.gifts.map((g) => g.status)).toEqual(['delivered', 'pending'])
    expect(forgetGift(after, 'gb').gifts.map((g) => g.id)).toEqual(['ga'])
  })

  it('keeps the newest 100 delivered and every pending one', () => {
    let d = sendGift(emptyLive(), 'b', gift, 'waiting', 0)
    for (let i = 0; i < 105; i++) d = markDelivered(sendGift(d, 'a', gift, `g${i}`, i), 'a', [`g${i}`])
    expect(d.gifts).toHaveLength(101)
    expect(d.gifts[0].id).toBe('waiting')
    expect(d.gifts[1].id).toBe('g5')
  })

  it('hands out no more pending gifts at once than a sheet remembers', () => {
    let d = emptyLive()
    for (let i = 0; i < 205; i++) d = sendGift(d, 'a', gift, `g${i}`, i)
    expect(pendingFor(d, 'a').map((g) => g.id)).toEqual(Array.from({ length: 200 }, (_, i) => `g${i}`))
  })
})

describe('reading the live file', () => {
  it('drops bad entries and keeps unknown keys', () => {
    const good = { ...sendGift(emptyLive(), 'a', { kind: 'item', item: rope }, 'g', 1).gifts[0], later: 1 }
    const row = { id: 's', ...rope, later: 2 }
    const d = readLive({
      extra: 3,
      stash: { later: 4, items: [row, { id: 't', ...rope, name: '' }, { ...rope }, null], coins: { gp: 2, sp: -1, zz: 5 } },
      gifts: [good, { ...good, status: 'lost' }, { ...good, id: '' }, { ...good, characterId: 7 }, { ...good, kind: 'xp' }, null]
    })
    expect(d).toEqual({ extra: 3, stash: { later: 4, items: [row], coins: { ...coins({ gp: 2 }), zz: 5 } }, gifts: [good] })
    expect(parseServerMessage({ type: 'gift', gift: pendingFor(d, 'a')[0] })).not.toBeNull()
    expect(pendingFor(d, 'a')[0]).toEqual({ id: 'g', kind: 'item', item: rope })
    expect(readLive('nonsense')).toEqual(emptyLive())
    expect(readLive(emptyLive())).toEqual(emptyLive())
  })
})

describe('applying a gift to a sheet', () => {
  it('adds an item once', () => {
    const c = createBlankCharacter()
    const gift: Gift = { id: 'g1', kind: 'item', item: rope }
    expect(applyGift(c, gift)).toBe(true)
    expect(c.inventory).toEqual([{ ...rope, id: expect.any(String), equipped: false, attuned: false }])
    expect(applyGift(c, gift)).toBe(false)
    expect(c.inventory).toHaveLength(1)
    expect(c.liveGifts).toEqual(['g1'])
  })

  it('adds coins, and a condition only once', () => {
    const c = createBlankCharacter()
    c.coins.gp = 5
    applyGift(c, { id: 'a', kind: 'coins', coins: coins({ gp: 10 }) })
    expect(c.coins).toEqual(coins({ gp: 15 }))
    applyGift(c, { id: 'b', kind: 'condition', condition: 'Poisoned' })
    applyGift(c, { id: 'c', kind: 'condition', condition: 'Poisoned' })
    expect(c.state.conditions).toEqual(['Poisoned'])
  })

  it('adds numbers to coins a hand edit left as text', () => {
    const c = createBlankCharacter()
    Object.assign(c.coins, { gp: '5', sp: 'lots' })
    applyGift(c, { id: 'a', kind: 'coins', coins: coins({ gp: 10, sp: 2 }) })
    expect(c.coins).toEqual(coins({ gp: 15, sp: 2 }))
  })

  it('remembers the newest 200 ids', () => {
    const c = createBlankCharacter()
    expect(c.liveGifts).toBeUndefined()
    for (let i = 0; i <= 200; i++) applyGift(c, { id: `g${i}`, kind: 'condition', condition: 'Prone' })
    expect(c.liveGifts).toHaveLength(200)
    expect(c.liveGifts![0]).toBe('g1')
  })
})

describe('the player view', () => {
  const S = 'SECRET-SENTINEL'
  const quest = { id: 'q1', title: 'Find the lantern', status: 'active' as const, revealed: true, text: 'It was last seen at the ford.', dmNotes: S }

  it('holds nothing the DM did not reveal', () => {
    const prep = {
      ...emptyPrep(),
      encounters: [{ id: 'e', name: S, enemies: [] }],
      tables: [{ id: 't', name: S, text: S }],
      quests: [quest, { ...quest, id: 'q2', title: S, revealed: false, text: S }],
      npcs: [
        { id: 'n1', name: 'Old Tam', revealed: true, text: 'Runs the ferry.', dmNotes: S },
        { id: 'n2', name: S, revealed: false, text: S, dmNotes: S }
      ]
    } satisfies DmPrep
    const view = playerView(prep, stashAdd(emptyLive(), { item: rope }, 's1'), 'Test Rogue', ['Test Rogue'])
    expect(JSON.stringify(view)).not.toContain(S)
    expect(view.quests).toEqual([{ id: 'q1', title: quest.title, status: 'active', text: quest.text }])
    expect(view.npcs).toEqual([{ id: 'n1', name: 'Old Tam', text: 'Runs the ferry.' }])
    expect(accepted(view)).toEqual({ type: 'view', view })
  })

  it('sorts quests by status and NPCs by name', () => {
    const npc = { id: 'n', revealed: true, text: '', dmNotes: '' }
    const view = playerView({
      ...emptyPrep(),
      quests: [{ ...quest, id: 'f', status: 'failed' }, { ...quest, id: 'd', status: 'done' }, { ...quest, id: 'a' }],
      npcs: [{ ...npc, name: 'Zed' }, { ...npc, name: 'Ann' }]
    }, emptyLive(), 'x', [])
    expect(view.quests.map((q) => q.id)).toEqual(['a', 'd', 'f'])
    expect(view.npcs.map((p) => p.name)).toEqual(['Ann', 'Zed'])
  })

  it('is always accepted by the player\'s app, whatever the DM typed', () => {
    const long = 'n'.repeat(LIMITS.name + 50)
    const quests = Array.from({ length: LIMITS.quests + 5 }, (_, i) => ({ ...quest, id: `q${i}` }))
    quests[0] = { ...quest, id: 'blank', title: '', text: 't'.repeat(LIMITS.text + 1) }
    quests[1] = { ...quest, id: '' }
    quests[2] = { ...quest, id: 'i'.repeat(LIMITS.id + 1) }
    const npcs = [{ id: 'n1', name: long, revealed: true, text: '', dmNotes: '' }, { id: 'n2', name: '\u0001 ', revealed: true, text: '', dmNotes: '' }]
    const live = {
      stash: { items: [{ id: '', ...rope }, { id: 's', ...rope, name: '' }, { id: 'ok', ...rope }], coins: coins({ gp: LIMITS.coins + 1 }) },
      gifts: []
    }
    const view = playerView({ ...emptyPrep(), quests, npcs }, live, '', ['', long, ...Array(20).fill('p')])
    expect(accepted(view)).not.toBeNull()
    expect(view.quests[0].title).toBe('(untitled quest)')
    expect(view.quests).toHaveLength(LIMITS.quests)
    expect(view.npcs.map((p) => p.name)).toEqual(['(unnamed NPC)', long.slice(0, LIMITS.name)])
    expect(view.stash.items.map((i) => i.id)).toEqual(['ok'])
    expect(view.stash.coins.gp).toBe(LIMITS.coins)
  })
})

describe('applying gifts to a sheet', () => {
  it('leaves coins the gift does not add to as they are', () => {
    const c = createBlankCharacter()
    ;(c.coins as unknown as Record<string, unknown>).cp = 'lots'
    applyGift(c, { id: 'g', kind: 'coins', coins: coins({ gp: 2 }) })
    expect(c.coins.cp).toBe('lots')
    expect(c.coins.gp).toBe(2)
  })

  it('keeps a gift that landed after a result was worked out', () => {
    const before = createBlankCharacter()
    const draft = structuredClone(before)
    applyGift(draft, { id: 'g1', kind: 'coins', coins: coins({ gp: 5 }) })
    applyGift(draft, { id: 'g2', kind: 'item', item: rope })
    applyGift(draft, { id: 'g3', kind: 'condition', condition: 'Poisoned' } as Gift)
    const after = structuredClone(before)
    after.name = 'Leveled'
    assignKeepingGifts(draft, before, after)
    expect(draft.name).toBe('Leveled')
    expect(draft.coins.gp).toBe(5)
    expect(draft.inventory.map((i) => i.name)).toEqual([rope.name])
    expect(draft.state.conditions).toContain('Poisoned')
    expect(draft.liveGifts).toEqual(['g1', 'g2', 'g3'])
    expect(applyGift(draft, { id: 'g1', kind: 'coins', coins: coins({ gp: 5 }) })).toBe(false)
  })
})
