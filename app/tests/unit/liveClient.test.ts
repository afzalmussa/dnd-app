import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createLiveClient, type LiveClient, type LiveClientEvent } from '../../src/main/live/client'
import { createLiveServer, type LiveServer } from '../../src/main/live/server'
import { mutateLive, readLiveFile } from '../../src/main/live/store'
import { createBlankCharacter } from '../../src/shared/character'
import { LIMITS } from '../../src/shared/live/protocol'
import { emptyPrep } from '../../src/shared/rules/dmPrep'
import { applyGift, sendGift } from '../../src/shared/rules/partyLoot'

// Every host the client sends a request to, so a test can show it sent none.
const seen = vi.hoisted(() => ({ hosts: [] as string[] }))
vi.mock('node:http', async (original) => {
  const http = await original<typeof import('node:http')>()
  return {
    ...http,
    request: (options: { host: string }, ...rest: unknown[]) => {
      seen.hosts.push(options.host)
      return (http.request as (...a: unknown[]) => unknown)(options, ...rest)
    }
  }
})

const rope = { name: 'Hemp rope', quantity: 1, weight: 10, notes: '', itemId: null }

let dir = ''
let file = ''
let servers: { stop(): Promise<void> }[] = []
let clients: LiveClient[] = []

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'live-client-'))
  file = join(dir, 'main.json')
  seen.hosts = []
})

afterEach(async () => {
  for (const c of clients) await c.leave()
  for (const s of servers) await s.stop()
  clients = []
  servers = []
  rmSync(dir, { recursive: true, force: true })
})

async function startServer(): Promise<LiveServer> {
  const server = await createLiveServer({
    host: '127.0.0.1',
    ports: [0],
    party: () => new Map([['c1', 'Test Rogue']]),
    prep: () => emptyPrep(),
    pictures: () => [],
    move: () => {},
    read: () => readLiveFile(file),
    mutate: (change) => mutateLive(file, change),
    onChange: () => {}
  })
  servers.push(server)
  return server
}

function newClient(): { client: LiveClient; events: LiveClientEvent[] } {
  const events: LiveClientEvent[] = []
  const client = createLiveClient((e) => events.push(e))
  clients.push(client)
  return { client, events }
}

async function until<T>(check: () => T | undefined | null | false, ms = 4000): Promise<T> {
  const end = Date.now() + ms
  for (;;) {
    const value = check()
    if (value) return value
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
const gifts = (events: LiveClientEvent[]) => events.filter((e) => e.type === 'gift')
const statuses = (events: LiveClientEvent[]) => events.flatMap((e) => (e.type === 'status' ? [e.state] : []))
const giftStatus = (id: string) => readLiveFile(file).gifts.find((g) => g.id === id)?.status

function addGift(id: string): void {
  mutateLive(file, (d) => sendGift(d, 'c1', { kind: 'item', item: rope }, id, 1))
}

// A fake DM app on 127.0.0.1: joins always work, each events request runs the next script,
// and each send is recorded and answered with the next of `sendStatus` (200 when none are left).
async function stub(scripts: ((res: ServerResponse) => void)[], sendStatus: number[] = []): Promise<{ port: number; auth: string[]; sends: unknown[]; closeStreams(): void }> {
  const auth: string[] = []
  const streams: ServerResponse[] = []
  const sends: unknown[] = []
  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    if (req.url === '/v1/join') return void req.resume().on('end', () => res.end(JSON.stringify({ session: 'ab.cd' })))
    if (req.url === '/v1/send') {
      let body = ''
      req.setEncoding('utf8').on('data', (c: string) => (body += c)).on('end', () => {
        sends.push(JSON.parse(body))
        res.statusCode = sendStatus.shift() ?? 200
        res.end(res.statusCode === 409 ? '{"error":"That is not your token"}' : '{}')
      })
      return
    }
    req.resume()
    auth.push(req.headers.authorization ?? '')
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    streams.push(res)
    scripts.shift()?.(res)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  servers.push({ stop: () => new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections() }) })
  return { port: (server.address() as AddressInfo).port, auth, sends, closeStreams: () => { for (const r of streams) r.destroy() } }
}

const view = { type: 'view', view: { you: 'Test Rogue', players: [], stash: { items: [], coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 } }, quests: [], npcs: [] } }
const frame = (m: unknown) => `data: ${JSON.stringify(m)}\n\n`

describe('live table client', () => {
  it('join and receive the view and a gift', async () => {
    const server = await startServer()
    const { client, events } = newClient()
    expect(await client.join(`127.0.0.1:${server.port}`, server.code().toLowerCase(), 'c1')).toEqual({ ok: true })
    expect(client.characterId()).toBe('c1')
    await until(() => events.find((e) => e.type === 'view' && e.view.you === 'Test Rogue'))
    expect(statuses(events)).toContain('connected')
    addGift('g1')
    server.changed()
    const gift = await until(() => gifts(events)[0])
    expect(gift).toEqual({ type: 'gift', gift: { id: 'g1', kind: 'item', item: rope } })
  })

  it('a wrong code says Wrong code', async () => {
    const server = await startServer()
    const { client } = newClient()
    expect(await client.join(`127.0.0.1:${server.port}`, 'WRONGXXX', 'c1')).toEqual({ ok: false, error: 'Wrong code' })
    expect(client.characterId()).toBe(null)
  })

  it('an address outside the local network is refused without a request', async () => {
    const { client } = newClient()
    const result = await client.join('8.8.8.8:47474', 'ABCDEFGH', 'c1')
    expect(result.ok).toBe(false)
    expect((await client.join('example.com', 'ABCDEFGH', 'c1')).ok).toBe(false)
    expect(seen.hosts).toEqual([])
  })

  it('no ack without a save that holds the gift', async () => {
    const server = await startServer()
    const { client, events } = newClient()
    await client.join(`127.0.0.1:${server.port}`, server.code(), 'c1')
    addGift('g1')
    server.changed()
    await until(() => gifts(events)[0])
    const hero = createBlankCharacter()
    hero.id = 'c1'
    client.saved(hero) // the save that failed to hold the gift (no liveGifts)
    await pause(200)
    expect(giftStatus('g1')).toBe('pending')
    client.saved({ ...hero, id: 'someone else', liveGifts: ['g1'] })
    await pause(200)
    expect(giftStatus('g1')).toBe('pending')
    client.saved({ ...hero, liveGifts: ['g1'] })
    await until(() => giftStatus('g1') === 'delivered')
  })

  it('a pending gift survives a server restart and is applied once', async () => {
    const hero = createBlankCharacter()
    hero.id = 'c1'
    const { client, events } = newClient()
    let applied = 0
    const watch = () => { for (const e of gifts(events).slice(applied)) { applied++; if (e.type === 'gift') applyGift(hero, e.gift) } }

    const first = await startServer()
    addGift('g1')
    await client.join(`127.0.0.1:${first.port}`, first.code(), 'c1')
    await until(() => gifts(events).length === 1)
    watch()
    await first.stop()
    await until(() => events.find((e) => e.type === 'status' && e.state === 'closed' && e.reason === 'The DM closed the table.'))
    client.saved(hero) // the autosave lands while the table is closed
    expect(giftStatus('g1')).toBe('pending')

    const second = await startServer()
    expect(await client.join(`127.0.0.1:${second.port}`, second.code(), 'c1')).toEqual({ ok: true })
    await until(() => gifts(events).length === 2)
    watch() // already on the sheet: nothing changes, so there is no new save
    await until(() => giftStatus('g1') === 'delivered')
    second.changed()
    await pause(200)
    expect(gifts(events)).toHaveLength(2)
    expect(hero.inventory.filter((i) => i.name === rope.name)).toHaveLength(1)
    expect(hero.liveGifts).toEqual(['g1'])
  })

  it('a picture whose bytes do not match its hash is not passed on', async () => {
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3])
    const hash = createHash('sha256').update(bytes).digest('hex')
    const pic = (b: Buffer, h: string) => ({ type: 'picture', hash: h, width: 4, height: 4, data: b.toString('base64') })
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1])
    const { port } = await stub([(res) => {
      res.write(frame(pic(bytes, 'a'.repeat(64)))) // wrong hash
      res.write(frame(pic(png, createHash('sha256').update(png).digest('hex')))) // right hash, not a JPEG
      res.write(frame(view))
    }])
    const { client, events } = newClient()
    await client.join(`127.0.0.1:${port}`, 'ABCDEFGH', 'c1')
    await until(() => events.find((e) => e.type === 'view'))
    expect(events.some((e) => e.type === 'picture')).toBe(false)
    expect(hash).toHaveLength(64)
  })

  it('a good picture and a map reach onEvent', async () => {
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3])
    const pic = { type: 'picture', hash: createHash('sha256').update(bytes).digest('hex'), width: 4, height: 4, data: bytes.toString('base64') }
    const { port } = await stub([(res) => {
      res.write(frame(pic))
      res.write(frame({ type: 'map', map: null }))
    }])
    const { client, events } = newClient()
    await client.join(`127.0.0.1:${port}`, 'ABCDEFGH', 'c1')
    await until(() => events.find((e) => e.type === 'map'))
    expect(events.filter((e) => e.type !== 'status')).toEqual([pic, { type: 'map', map: null }])
  })

  it('move posts tokenId, col and row and returns the refusal text on 409', async () => {
    const stubbed = await stub([() => {}], [200, 409, 429])
    const { client } = newClient()
    expect(await client.move('t1', 1, 2)).toEqual({ ok: false, error: 'Not connected' })
    await client.join(`127.0.0.1:${stubbed.port}`, 'ABCDEFGH', 'c1')
    expect(await client.move('t1', 1, 2)).toEqual({ ok: true })
    expect(stubbed.sends).toContainEqual({ type: 'move', tokenId: 't1', col: 1, row: 2 })
    expect(await client.move('t1', 1, 2)).toEqual({ ok: false, error: 'That is not your token' })
    expect(await client.move('t1', 1, 2)).toEqual({ ok: false, error: 'Slow down' })
    expect(await client.move('t1', 1.5, 2)).toMatchObject({ ok: false })
  })

  it('an invalid event is ignored and an oversized one closes the link', async () => {
    const { port } = await stub([(res) => {
      res.write(frame({ type: 'screen' }))
      res.write('data: not json\n\n')
      res.write(': keep-alive\n\n')
      res.write(frame(view))
      res.write(`data: ${'x'.repeat(LIMITS.event + 10)}`)
    }])
    const { client, events } = newClient()
    expect(await client.join(`127.0.0.1:${port}`, 'ABCDEFGH', 'c1')).toEqual({ ok: true })
    const closed = await until(() => events.find((e) => e.type === 'status' && e.state === 'closed'))
    expect(closed).toMatchObject({ reason: expect.stringMatching(/too much/) })
    expect(events.filter((e) => e.type !== 'status')).toEqual([view])
    expect(client.characterId()).toBe(null)
  })

  it('a complete event over the limit closes the link and is not passed on', async () => {
    // Valid JSON once the padding is ignored, so only the size check stops it.
    const { port } = await stub([(res) => res.write(`data: {"type":"bye","reason":"x"${' '.repeat(LIMITS.event)}}

`)])
    const { client, events } = newClient()
    await client.join(`127.0.0.1:${port}`, 'ABCDEFGH', 'c1')
    const closed = await until(() => events.find((e) => e.type === 'status' && e.state === 'closed'))
    expect(closed).toMatchObject({ reason: expect.stringMatching(/too much/) })
  })

  it('the saved sheet is remembered per character, and a load replaces it', async () => {
    const hero = { ...createBlankCharacter(), id: 'c1', liveGifts: ['g1'] }
    const { client, events } = newClient()
    client.saved(hero)
    client.saved({ ...createBlankCharacter(), id: 'c2' }) // another character's save keeps c1's list
    const first = await startServer()
    addGift('g1')
    await client.join(`127.0.0.1:${first.port}`, first.code(), 'c1')
    await until(() => giftStatus('g1') === 'delivered') // a resend the saved sheet already holds
    await client.leave()

    addGift('g2')
    client.loaded({ ...hero, liveGifts: ['g2'] })
    client.loaded({ ...hero, liveGifts: [] }) // an older file restored: it holds neither
    await client.join(`127.0.0.1:${first.port}`, first.code(), 'c1')
    await until(() => gifts(events).some((e) => e.type === 'gift' && e.gift.id === 'g2'))
    await pause(200)
    expect(giftStatus('g2')).toBe('pending')
  })

  it('a load that lacks a gift received but not yet acknowledged asks the DM to send it again', async () => {
    const server = await startServer()
    const { client, events } = newClient()
    await client.join(`127.0.0.1:${server.port}`, server.code(), 'c1')
    addGift('g1')
    server.changed()
    await until(() => gifts(events).length === 1)
    const hero = { ...createBlankCharacter(), id: 'c1' }
    client.loaded({ ...hero, id: 'c2' }) // another character: nothing asked
    client.loaded({ ...hero, liveGifts: [] }) // the sheet was reopened before its autosave
    await until(() => gifts(events).length === 2)
    await pause(200)
    expect(gifts(events)).toHaveLength(2)
    expect(statuses(events)).not.toContain('closed')
    client.loaded({ ...hero, liveGifts: ['g1'] })
    await until(() => giftStatus('g1') === 'delivered')
  })

  it('a failed ack is retried on the next save and on reconnect', async () => {
    const gift = { type: 'gift', gift: { id: 'g1', kind: 'condition', condition: 'Prone' } }
    const fake = await stub([(res) => res.write(frame(gift)), (res) => res.write(frame(view))], [500, 500])
    const { client, events } = newClient()
    await client.join(`127.0.0.1:${fake.port}`, 'ABCDEFGH', 'c1')
    await until(() => gifts(events)[0])
    const hero = { ...createBlankCharacter(), id: 'c1', liveGifts: ['g1'] }
    const acks = () => fake.sends.filter((m) => (m as { type: string }).type === 'ack')
    client.saved(hero)
    await until(() => acks().length === 1)
    client.saved(hero)
    await until(() => acks().length === 2)
    fake.closeStreams()
    await until(() => acks().length === 3)
    expect(acks()).toEqual(Array(3).fill({ type: 'ack', giftIds: ['g1'] }))
    client.saved(hero)
    await pause(200)
    expect(acks()).toHaveLength(3) // the third went through
  })

  it('leave while a join is on its way stops it connecting', async () => {
    const server = await startServer()
    const { client, events } = newClient()
    const joining = client.join(`127.0.0.1:${server.port}`, server.code(), 'c1')
    await client.leave()
    expect((await joining).ok).toBe(false)
    await pause(200)
    expect(client.characterId()).toBe(null)
    expect(statuses(events)).not.toContain('connected')
  })

  it('20 invalid events in a row close the link', async () => {
    const { port } = await stub([(res) => { for (let i = 0; i < 20; i++) res.write(frame({ type: 'screen' })) }])
    const { client, events } = newClient()
    await client.join(`127.0.0.1:${port}`, 'ABCDEFGH', 'c1')
    const closed = await until(() => events.find((e) => e.type === 'status' && e.state === 'closed'))
    expect(closed).toMatchObject({ reason: expect.stringMatching(/could not be read/) })
  })

  it('bye closes with the DM\'s reason; reconnect after a dropped stream keeps the session', async () => {
    const server = await startServer()
    const { client, events } = newClient()
    await client.join(`127.0.0.1:${server.port}`, server.code(), 'c1')
    await until(() => events.find((e) => e.type === 'view'))
    server.kick('c1')
    await until(() => events.find((e) => e.type === 'status' && e.state === 'closed' && e.reason === 'The DM disconnected you.'))
    expect(client.characterId()).toBe(null)

    const fake = await stub([(res) => { res.write(frame(view)); setTimeout(() => res.destroy(), 50) }, (res) => res.write(frame(view))])
    const other = newClient()
    await other.client.join(`127.0.0.1:${fake.port}`, 'ABCDEFGH', 'c1')
    await until(() => statuses(other.events).filter((s) => s === 'connected').length === 2)
    expect(statuses(other.events)).toEqual(['connected', 'reconnecting', 'connected'])
    expect(fake.auth).toEqual(['Bearer ab.cd', 'Bearer ab.cd'])
    expect(other.client.characterId()).toBe('c1')
  })
})
