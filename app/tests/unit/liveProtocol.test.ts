import { describe, expect, it } from 'vitest'
import {
  cleanText,
  isPrivateAddress,
  LIMITS,
  normalizeCode,
  parseClientMessage,
  parseGiftContent,
  parseHostInput,
  parseJoin,
  parseServerMessage,
  type PlayerView,
} from '../../src/shared/live/protocol'

const coins = { cp: 1, sp: 2, ep: 0, gp: 30, pp: 1 }
const item = { id: 's1', name: 'Rope', quantity: 2, weight: 10, notes: 'Hemp', itemId: null }
const view: PlayerView = {
  you: 'Hero One',
  players: ['Hero One', 'Hero Two'],
  stash: { items: [item], coins },
  quests: [{ id: 'q1', title: 'Find the mill', status: 'active', text: 'North road' }],
  npcs: [{ id: 'n1', name: 'Miller Ann', text: 'Sells bread' }],
}
const withView = (patch: (v: PlayerView) => void) => {
  const v = structuredClone(view)
  patch(v)
  return { type: 'view', view: v }
}

describe('parseClientMessage', () => {
  it('keeps known fields and drops the rest', () => {
    expect(parseClientMessage({ type: 'ack', giftIds: ['a'], extra: 1 })).toEqual({ type: 'ack', giftIds: ['a'] })
    expect(parseClientMessage({ type: 'claim', stashItemId: 's1' })).toEqual({ type: 'claim', stashItemId: 's1' })
    expect(parseClientMessage({ type: 'leave', why: 'x' })).toEqual({ type: 'leave' })
  })
  it('rejects bad sizes, unknown types and non-objects', () => {
    expect(parseClientMessage({ type: 'ack', giftIds: Array.from({ length: 51 }, (_, i) => `g${i}`) })).toBeNull()
    expect(parseClientMessage({ type: 'ack', giftIds: ['x'.repeat(101)] })).toBeNull()
    expect(parseClientMessage({ type: 'ack', giftIds: [5] })).toBeNull()
    expect(parseClientMessage({ type: 'claim', stashItemId: '' })).toBeNull()
    expect(parseClientMessage({ type: 'moveToken' })).toBeNull()
    for (const raw of ['x', null, [], undefined, 5]) expect(parseClientMessage(raw)).toBeNull()
  })
  it('never throws on hostile JSON', () => {
    let deep = '1'
    for (let i = 0; i < 5000; i++) deep = `{"giftIds":${deep}}`
    const hostile = [
      JSON.parse(deep),
      JSON.parse('{"__proto__":{"type":"ack"},"type":"ack","giftIds":["a"]}'),
      JSON.parse('{"__proto__":{"giftIds":["a"]},"type":"ack"}'),
      { type: 'ack', giftIds: new Array(1e6).fill('a') },
      { type: 'constructor' },
      { type: 'toString' },
    ]
    for (const raw of hostile) expect(() => parseClientMessage(raw)).not.toThrow()
    expect(parseClientMessage(hostile[1])).toEqual({ type: 'ack', giftIds: ['a'] })
    expect(parseClientMessage(hostile[2])).toBeNull()
    expect(parseClientMessage(hostile[3])).toBeNull()
    expect(parseClientMessage(hostile[4])).toBeNull()
  })
})

describe('parseServerMessage', () => {
  it('round-trips a valid view, gift and bye', () => {
    expect(parseServerMessage({ type: 'view', view })).toEqual({ type: 'view', view })
    const gift = { id: 'g1', kind: 'coins', coins }
    expect(parseServerMessage({ type: 'gift', gift })).toEqual({ type: 'gift', gift })
    expect(parseServerMessage({ type: 'bye', reason: 'Closed' })).toEqual({ type: 'bye', reason: 'Closed' })
  })
  it('rejects bad numbers, statuses and sizes', () => {
    for (const q of [1.5, 0, 1000]) expect(parseServerMessage(withView((v) => { v.stash.items[0].quantity = q }))).toBeNull()
    for (const c of [-1, 1000001]) expect(parseServerMessage(withView((v) => { v.stash.coins.gp = c }))).toBeNull()
    expect(parseServerMessage(withView((v) => { v.stash.items[0].weight = Number.NaN }))).toBeNull()
    expect(parseServerMessage(withView((v) => { v.quests[0].status = 'secret' as never }))).toBeNull()
    expect(parseServerMessage(withView((v) => { v.stash.items = Array.from({ length: 201 }, (_, i) => ({ ...item, id: `s${i}` })) }))).toBeNull()
    expect(parseServerMessage(withView((v) => { v.players = Array.from({ length: 11 }, () => 'P') }))).toBeNull()
  })
  it('rejects unknown gift kinds and unknown message types', () => {
    expect(parseServerMessage({ type: 'gift', gift: { id: 'g1', kind: 'xp', xp: 100 } })).toBeNull()
    expect(parseServerMessage({ type: 'screen' })).toBeNull()
  })
  it('accepts the largest view the limits allow, and it fits in one event', () => {
    const s = (n: number) => String.fromCharCode(0x20ac).repeat(n) // 3 bytes in UTF-8
    const max = LIMITS.coins
    const big: PlayerView = {
      you: s(LIMITS.name),
      players: Array.from({ length: LIMITS.players }, () => s(LIMITS.name)),
      stash: {
        items: Array.from({ length: LIMITS.stash }, () => ({
          id: s(LIMITS.id), name: s(LIMITS.name), quantity: LIMITS.quantity, weight: 999.123456789, notes: s(LIMITS.text), itemId: s(LIMITS.id),
        })),
        coins: { cp: max, sp: max, ep: max, gp: max, pp: max },
      },
      quests: Array.from({ length: LIMITS.quests }, () => ({ id: s(LIMITS.id), title: s(LIMITS.name), status: 'active' as const, text: s(LIMITS.text) })),
      npcs: Array.from({ length: LIMITS.npcs }, () => ({ id: s(LIMITS.id), name: s(LIMITS.name), text: s(LIMITS.text) })),
    }
    const msg = { type: 'view', view: big }
    expect(parseServerMessage(msg)).toEqual(msg)
    expect(new TextEncoder().encode(JSON.stringify(msg)).length).toBeLessThan(LIMITS.event)
  })
  it('drops extra fields everywhere', () => {
    const parsed = parseServerMessage(withView((v) => { Object.assign(v.quests[0], { dmNotes: 'SECRET' }) }))
    expect(JSON.stringify(parsed)).not.toContain('SECRET')
  })
})

describe('parseGiftContent', () => {
  it('accepts each kind', () => {
    const it1 = { kind: 'item', item: { name: 'Torch', quantity: 1, weight: 1, notes: '', itemId: 'phb-torch' } }
    expect(parseGiftContent(it1)).toEqual(it1)
    expect(parseGiftContent({ kind: 'condition', condition: 'Poisoned' })).toEqual({ kind: 'condition', condition: 'Poisoned' })
    expect(parseGiftContent({ kind: 'condition', condition: 'x'.repeat(41) })).toBeNull()
    expect(parseGiftContent({ kind: 'coins', coins: { ...coins, gp: '5' } })).toBeNull()
  })
})

describe('cleanText', () => {
  it('strips controls except newline and tab, and checks length', () => {
    expect(cleanText('a\u0000b\nc\t', 10)).toBe('ab\nc\t')
    expect(cleanText('a\u007fb\u001b', 10)).toBe('ab')
    expect(cleanText('x'.repeat(11), 10)).toBeNull()
    expect(cleanText(5, 10)).toBeNull()
    expect(cleanText('<b>hi</b>', 20)).toBe('<b>hi</b>')
  })
})

describe('parseJoin', () => {
  it('keeps the raw code and needs every field', () => {
    expect(parseJoin({ protocol: 1, code: 'abcd-efgh', characterId: 'id' })).toEqual({ protocol: 1, code: 'abcd-efgh', characterId: 'id' })
    expect(parseJoin({ protocol: 2, code: 'x', characterId: 'id' })).toEqual({ protocol: 2, code: 'x', characterId: 'id' })
    expect(parseJoin({ protocol: 1, code: 'abcd-efgh' })).toBeNull()
    expect(parseJoin({ protocol: '1', code: 'abcd-efgh', characterId: 'id' })).toBeNull()
  })
})

describe('isPrivateAddress', () => {
  it('accepts loopback, private and link-local', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.20', '169.254.1.1', '::1', 'fe80::1', 'fd00::1', '::ffff:192.168.1.5', 'FE80::1%12'])
      expect(isPrivateAddress(ip), ip).toBe(true)
  })
  it('strips a zone only from IPv6', () => {
    expect(isPrivateAddress('fe80::1%eth0')).toBe(true)
    expect(isPrivateAddress('192.168.1.5%eth0')).toBe(false)
    expect(isPrivateAddress('10.0.0.1%x')).toBe(false)
  })
  it('refuses everything else', () => {
    for (const ip of ['172.32.0.1', '8.8.8.8', '100.64.0.1', '::ffff:8.8.8.8', '2001:db8::1', '', 'localhost', '192.168.1', '192.168.1.256', '010.1.2.3', '::', 'fec0::1'])
      expect(isPrivateAddress(ip), ip).toBe(false)
  })
})

describe('parseHostInput', () => {
  it('accepts private IPv4 with an optional port', () => {
    expect(parseHostInput('192.168.1.20')).toEqual({ host: '192.168.1.20', port: 47474 })
    expect(parseHostInput(' 192.168.1.20:5000 ')).toEqual({ host: '192.168.1.20', port: 5000 })
    expect(parseHostInput('127.0.0.1:1')).toEqual({ host: '127.0.0.1', port: 1 })
  })
  it('refuses public addresses, names, bad ports and URLs', () => {
    for (const t of ['8.8.8.8', 'example.com', '192.168.1.20:70000', '192.168.1.20:0', 'file:///c:/x', '::1', '192.168.1.20:'])
      expect(parseHostInput(t), t).toBeNull()
  })
})

describe('normalizeCode', () => {
  it('upper-cases and removes dashes and spaces', () => {
    expect(normalizeCode(' abcd-efgh ')).toBe('ABCDEFGH')
  })
})

describe('protocol 2 messages', () => {
  const map = () => ({
    picture: { id: 'b'.repeat(64) + '.jpg', width: 100, height: 80 },
    cols: 10, rows: 8,
    grid: { size: 10, offsetX: 0, offsetY: 0, show: true, feet: 5 },
    fog: 'AAEC', canMove: true,
    tokens: [{ id: 't1', label: 'Orc', color: '#112233', size: 1, col: 2, row: 3, mine: false }],
    templates: [{ id: 'p1', shape: 'cone', feet: 15, x: 1, y: 2, angle: 0, color: '#aabbcc' }],
    pins: [{ id: 'n1', label: 'Door', x: 0.5, y: 0.5 }],
  })
  const picture = () => ({ type: 'picture', hash: 'a'.repeat(64), width: 10, height: 10, data: '/9j/' })

  it('valid map, null map, picture and move parse to new objects', () => {
    const m = map()
    const parsed = parseServerMessage({ type: 'map', map: m, extra: 1 })
    expect(parsed).toEqual({ type: 'map', map: m })
    expect(parsed).not.toBe(m)
    expect(parseServerMessage({ type: 'map', map: null })).toEqual({ type: 'map', map: null })
    expect(parseServerMessage({ ...picture(), extra: 1 })).toEqual(picture())
    expect(parseClientMessage({ type: 'move', tokenId: 't1', col: 3, row: 4, x: 1 })).toEqual({ type: 'move', tokenId: 't1', col: 3, row: 4 })
  })
  it('a pin label as long as the DM allows parses', () => {
    const m = map()
    m.pins[0].label = 'x'.repeat(60)
    expect(parseServerMessage({ type: 'map', map: m })).toEqual({ type: 'map', map: m })
  })
  it('bad maps, pictures and moves are null', () => {
    const bad = (f: (m: ReturnType<typeof map>) => void) => { const m = map(); f(m); return parseServerMessage({ type: 'map', map: m }) }
    expect(bad((m) => (m.tokens[0].color = 'url(x)'))).toBeNull()
    expect(bad((m) => (m.tokens[0].label = 'x'.repeat(41)))).toBeNull()
    expect(bad((m) => (m.pins[0].label = 'x'.repeat(61)))).toBeNull()
    expect(bad((m) => (m.tokens[0].col = 1.5))).toBeNull()
    expect(bad((m) => (m.tokens = Array.from({ length: 201 }, () => m.tokens[0])))).toBeNull()
    expect(bad((m) => (m.fog = 'not base64!'))).toBeNull()
    expect(parseServerMessage({ ...picture(), hash: 'a'.repeat(63) })).toBeNull()
    expect(parseServerMessage({ ...picture(), data: 'not base64!' })).toBeNull()
    expect(parseClientMessage({ type: 'move', tokenId: 't1', col: 200, row: 0 })).toBeNull()
    expect(parseClientMessage({ type: 'move', tokenId: 't1', col: 1.5, row: 0 })).toBeNull()
  })
  it('never throws on odd input', () => {
    for (const t of ['map', 'picture'])
      for (const v of [JSON.parse('{"__proto__":{"a":1}}'), [], 5, null, { type: t, map: [], hash: 5 }]) {
        expect(() => parseServerMessage(v)).not.toThrow()
        expect(() => parseServerMessage({ type: t, map: v, picture: v })).not.toThrow()
      }
    expect(() => parseClientMessage(JSON.parse('{"type":"move","__proto__":{"a":1}}'))).not.toThrow()
  })
})
