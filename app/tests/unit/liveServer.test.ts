import { request } from 'node:http'
import { connect as connectSocket, createServer as createNetServer, type Socket } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { bindTarget, createLiveServer, type LiveServer, type LiveServerDeps } from '../../src/main/live/server'
import { emptyPrep, type DmPrep } from '../../src/shared/rules/dmPrep'
import { addToken, newMap, revealAll, moveToken } from '../../src/shared/rules/maps'
import { pictureKey, setPlayersMove, shareMap, type BakedPicture } from '../../src/shared/rules/playerMap'
import { emptyLive, sendGift, stashAdd, type LiveData } from '../../src/shared/rules/partyLoot'

const MINUTE = 60_000
const rope = { name: 'Hemp rope', quantity: 1, weight: 10, notes: '', itemId: null }

interface Reply { status: number; body: Record<string, unknown> }

let server: LiveServer | null = null
let clock = 1_000_000
let live: LiveData = emptyLive()
let prep: DmPrep = emptyPrep()
let ids = 0
let pictures: BakedPicture[] = []
let moves: unknown[][] = []

async function start(extra: Partial<LiveServerDeps> = {}): Promise<LiveServer> {
  server = await createLiveServer({
    host: '127.0.0.1',
    ports: [0],
    party: () => new Map([['c1', 'Test Rogue'], ['c2', 'Test Bard']]),
    prep: () => prep,
    pictures: () => pictures,
    move: (...a) => void moves.push(a),
    read: () => live,
    mutate: (change) => {
      const next = change(live)
      if (next) live = next
      return next
    },
    onChange: () => {},
    now: () => clock,
    newId: () => `id${++ids}`,
    ...extra
  })
  return server
}

afterEach(async () => {
  await server?.stop()
  server = null
  clock = 1_000_000
  live = emptyLive()
  prep = emptyPrep()
  pictures = []
  moves = []
})

function call(method: string, path: string, opts: { body?: string; headers?: Record<string, string> } = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string | number> = { ...opts.headers }
    if (opts.body !== undefined) {
      headers['Content-Type'] ??= 'application/json'
      headers['Content-Length'] = Buffer.byteLength(opts.body)
    }
    const req = request({ host: '127.0.0.1', port: server!.port, method, path, headers, agent: false }, (res) => {
      let text = ''
      res.setEncoding('utf8')
      res.on('data', (c: string) => (text += c))
      res.on('end', () => resolve({ status: res.statusCode!, body: text ? JSON.parse(text) : {} }))
    })
    req.on('error', reject)
    req.end(opts.body)
  })
}

const post = (path: string, data: unknown, headers: Record<string, string> = {}) => call('POST', path, { body: JSON.stringify(data), headers })
const join = (code: string, characterId = 'c1', protocol = 2) => post('/v1/join', { protocol, code, characterId })
const auth = (session: unknown) => ({ Authorization: `Bearer ${session}` })
const send = (session: unknown, msg: unknown) => post('/v1/send', msg, auth(session))
async function joined(characterId = 'c1'): Promise<string> {
  const r = await join(server!.code(), characterId)
  expect(r.status).toBe(200)
  return r.body.session as string
}

// Reads server-sent events one at a time; `raw` keeps everything received.
function openEvents(session: string): Promise<{ next(): Promise<Record<string, any>>; ended: Promise<void>; raw: () => string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: server!.port, method: 'GET', path: '/v1/events', headers: auth(session), agent: false }, (res) => {
      if (res.statusCode !== 200) return reject(new Error(`status ${res.statusCode}`))
      let raw = ''
      let buffer = ''
      const queue: Record<string, any>[] = []
      const waiting: ((m: Record<string, any>) => void)[] = []
      res.setEncoding('utf8')
      res.on('data', (c: string) => {
        raw += c
        buffer += c
        let at: number
        while ((at = buffer.indexOf('\n\n')) >= 0) {
          const frame = buffer.slice(0, at)
          buffer = buffer.slice(at + 2)
          if (!frame.startsWith('data: ')) continue
          const msg = JSON.parse(frame.slice(6))
          const w = waiting.shift()
          if (w) w(msg)
          else queue.push(msg)
        }
      })
      const ended = new Promise<void>((done) => res.on('close', done))
      resolve({
        next: () => (queue.length ? Promise.resolve(queue.shift()!) : new Promise((r) => waiting.push(r))),
        ended,
        raw: () => raw
      })
    })
    req.on('error', reject)
    req.end()
  })
}

describe('live table server', () => {
  it('join with the code gets a session; a wrong code gets 401', async () => {
    await start()
    const code = server!.code()
    expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/)
    expect((await join('WRONGXXX')).status).toBe(401)
    const r = await join(`${code.slice(0, 4)}-${code.slice(4)}`.toLowerCase())
    expect(r.status).toBe(200)
    expect(r.body.session).toMatch(/^[0-9a-f]+\.[0-9a-f]{64}$/)
    expect(server!.sessions()).toEqual([{ characterId: 'c1', name: 'Test Rogue', address: '127.0.0.1', streaming: false }])
  })

  it('the sixth wrong code from one address in 10 minutes gets 429, and 5 minutes later it may try again', async () => {
    await start()
    for (let i = 0; i < 5; i++) expect((await join('WRONGXXX')).status).toBe(401)
    expect((await join('WRONGXXX')).status).toBe(429)
    expect((await join(server!.code())).status).toBe(429)
    clock += 5 * MINUTE
    expect((await join(server!.code())).status).toBe(200)
  })

  it('30 wrong codes close joins until newCode()', async () => {
    await start()
    for (let i = 0; i < 30; i++) {
      if (i % 5 === 0) clock += 10 * MINUTE
      expect((await join('WRONGXXX')).status).toBe(401)
    }
    expect(server!.joinsClosed()).toBe(true)
    clock += 10 * MINUTE
    expect((await join(server!.code())).status).toBe(429)
    const old = server!.code()
    server!.newCode()
    expect(server!.joinsClosed()).toBe(false)
    if (server!.code() !== old) expect((await join(old)).status).toBe(401)
    expect((await join(server!.code())).status).toBe(200)
  })

  it('a request with an Origin header is refused', async () => {
    await start()
    const session = await joined()
    const browser = { Origin: 'http://example.test' }
    expect((await post('/v1/join', { protocol: 1, code: server!.code(), characterId: 'c2' }, browser)).status).toBe(403)
    expect((await call('GET', '/v1/events', { headers: { ...auth(session), ...browser } })).status).toBe(403)
    const session2 = session
    expect((await post('/v1/send', { type: 'leave' }, { ...auth(session2), ...browser })).status).toBe(403)
    expect((await post('/v1/send', { type: 'leave' }, { ...auth(session2), 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403)
    expect((await call('GET', '/other')).status).toBe(404)
  })

  it('an address that is not allowed is refused', async () => {
    await start({ allowAddress: () => false })
    await expect(join('ANYTHING')).rejects.toThrow()
  })

  it('a 2 KB join body gets 413; a 17 KB send body gets 413; text/plain gets 415; bad JSON gets 400; type moveToken gets 400', async () => {
    await start()
    expect((await post('/v1/join', { protocol: 1, code: 'x'.repeat(2048), characterId: 'c1' })).status).toBe(413)
    const session = await joined()
    expect((await send(session, { type: 'ack', giftIds: ['x'.repeat(17 * 1024)] })).status).toBe(413)
    expect((await call('POST', '/v1/send', { body: '{"type":"leave"}', headers: { ...auth(session), 'Content-Type': 'text/plain' } })).status).toBe(415)
    expect((await call('POST', '/v1/send', { body: '{', headers: auth(session) })).status).toBe(400)
    expect((await call('POST', '/v1/join', { body: 'nope' })).status).toBe(400)
    expect((await send(session, { type: 'moveToken', x: 1 })).status).toBe(400)
    expect((await send('0.0', { type: 'leave' })).status).toBe(401)
  })

  it('a character not in the DM folder gets 403; a second join for c1 gets 409 until the first leaves or is kicked', async () => {
    await start()
    expect((await join(server!.code(), 'c9')).status).toBe(403)
    const first = await joined('c1')
    await (await openEvents(first)).next()
    expect((await join(server!.code(), 'c1')).status).toBe(409)
    expect((await send(first, { type: 'leave' })).status).toBe(200)
    expect(server!.sessions()).toEqual([])
    expect((await send(first, { type: 'leave' })).status).toBe(401)
    await (await openEvents(await joined('c1'))).next()
    expect((await join(server!.code(), 'c1')).status).toBe(409)
    server!.kick('c1')
    await joined('c1')
  })

  it('a join for a seat with no open stream, from the same address, replaces that session', async () => {
    await start()
    const crashed = await joined('c1')
    const again = await joined('c1')
    expect(server!.sessions()).toHaveLength(1)
    expect((await send(crashed, { type: 'leave' })).status).toBe(401)
    const events = await openEvents(again)
    expect((await events.next()).type).toBe('view')
    expect((await join(server!.code(), 'c1')).status).toBe(409) // its stream is open now
  })

  it('a new stream for a session drops the old one', async () => {
    await start()
    const session = await joined('c1')
    const old = await openEvents(session)
    await old.next()
    const fresh = await openEvents(session)
    await fresh.next()
    await old.ended
    expect(server!.sessions()).toMatchObject([{ characterId: 'c1', streaming: true }])
  })

  it('a protocol 1 join is refused with the update message', async () => {
    await start()
    const r = await join(server!.code(), 'c1', 1)
    expect(r.status).toBe(400)
    expect(r.body.error).toMatch(/Update/)
  })

  it('the stream starts with a view and the pending gifts of that character only', async () => {
    live = sendGift(sendGift(emptyLive(), 'c1', { kind: 'condition', condition: 'Prone' }, 'g1', 1), 'c2', { kind: 'condition', condition: 'Blinded' }, 'g2', 1)
    await start()
    const events = await openEvents(await joined('c1'))
    const view = await events.next()
    expect(view).toMatchObject({ type: 'view', view: { you: 'Test Rogue', players: ['Test Rogue'] } })
    expect(await events.next()).toEqual({ type: 'map', map: null })
    expect(await events.next()).toEqual({ type: 'gift', gift: { id: 'g1', kind: 'condition', condition: 'Prone' } })
    expect(server!.sessions()[0].streaming).toBe(true)
    server!.changed() // nothing changed: no frame at all
    live = stashAdd(live, { item: rope }, 's1')
    server!.changed()
    expect((await events.next()).view.stash.items).toHaveLength(1) // and g1 is not sent twice on one stream
    expect(events.raw().match(/"type":"view"/g)).toHaveLength(2)
    expect(events.raw()).not.toContain('g2')
  })

  it('ack marks only the session\'s own gifts', async () => {
    live = sendGift(sendGift(emptyLive(), 'c1', { kind: 'condition', condition: 'Prone' }, 'g1', 1), 'c2', { kind: 'condition', condition: 'Blinded' }, 'g2', 1)
    await start()
    const session = await joined('c1')
    expect((await send(session, { type: 'ack', giftIds: ['g2', 'g1'] })).status).toBe(200)
    expect(live.gifts.map((g) => [g.id, g.status])).toEqual([['g1', 'delivered'], ['g2', 'pending']])
  })

  it('claim gives the item to the session\'s character once; the second claim gets 409', async () => {
    live = stashAdd(emptyLive(), { item: rope }, 's1')
    await start()
    const rogue = await joined('c1')
    const bard = await joined('c2')
    const events = await openEvents(rogue)
    await events.next()
    await events.next() // the no-map frame
    expect((await send(rogue, { type: 'claim', stashItemId: 's1' })).status).toBe(200)
    expect((await send(bard, { type: 'claim', stashItemId: 's1' })).status).toBe(409)
    expect(live.stash.items).toEqual([])
    expect(live.gifts).toMatchObject([{ characterId: 'c1', from: 'claim', status: 'pending', kind: 'item', item: rope }])
    expect((await events.next()).type).toBe('view')
    expect(await events.next()).toMatchObject({ type: 'gift', gift: { kind: 'item', item: rope } })
  })

  it('a failing write answers 500 and the server keeps running', async () => {
    await start({ mutate: () => { throw new Error('C:\\secret\\path cannot be written') } })
    live = stashAdd(emptyLive(), { item: rope }, 's1')
    const session = await joined('c1')
    const r = await send(session, { type: 'claim', stashItemId: 's1' })
    expect(r.status).toBe(500)
    expect(JSON.stringify(r.body)).not.toContain('secret')
    expect((await send(session, { type: 'leave' })).status).toBe(200)
  })

  it('changed() resends a view without hidden entries', async () => {
    const quest = { id: 'q1', title: 'Find the bell', status: 'active' as const, revealed: true, text: 'Known to all', dmNotes: 'SECRET-SENTINEL' }
    prep = { ...emptyPrep(), quests: [quest, { ...quest, id: 'q2', revealed: false, text: 'SECRET-SENTINEL' }] }
    await start()
    const events = await openEvents(await joined('c1'))
    expect((await events.next()).view.quests).toEqual([{ id: 'q1', title: 'Find the bell', status: 'active', text: 'Known to all' }])
    await events.next() // the no-map frame
    prep = { ...prep, quests: prep.quests!.map((q) => ({ ...q, revealed: false })) }
    server!.changed()
    expect((await events.next()).view.quests).toEqual([])
    expect(events.raw()).not.toContain('SECRET-SENTINEL')
  })

  it('stop() ends every stream with bye and frees the port', async () => {
    await start()
    const events = await openEvents(await joined('c1'))
    await events.next()
    await events.next() // the no-map frame
    const port = server!.port
    await server!.stop()
    server = null
    expect(await events.next()).toEqual({ type: 'bye', reason: expect.any(String) })
    await events.ended
    const probe = createNetServer()
    await new Promise<void>((resolve, reject) => probe.once('error', reject).listen(port, '127.0.0.1', resolve))
    await new Promise((r) => probe.close(r))
  })

  it('a message that changes nothing pushes nothing', async () => {
    let changes = 0
    await start({ onChange: () => changes++ })
    const session = await joined('c1')
    const events = await openEvents(session)
    await events.next()
    const before = { changes, raw: events.raw() }
    live = { ...live, gifts: [] }
    for (let i = 0; i < 20; i++) expect((await send(session, { type: 'ack', giftIds: ['nope'] })).status).toBe(200)
    expect((await send(session, { type: 'claim', stashItemId: 'gone' })).status).toBe(409)
    expect(changes).toBe(before.changes)
    expect(events.raw()).toBe(before.raw)
  })

  it('a stream whose reader stopped reading is dropped, and the session can open a new one', async () => {
    const quests = Array.from({ length: 100 }, (_, i) => ({ id: `q${i}`, title: 'Q', status: 'active' as const, revealed: true, text: 'x'.repeat(2000), dmNotes: '' }))
    prep = { ...emptyPrep(), quests }
    await start({ maxBuffered: 1024 * 1024 }) // above one view (about 200 KB)
    const session = await joined('c1')
    await new Promise<void>((resolve, reject) => {
      request({ host: '127.0.0.1', port: server!.port, path: '/v1/events', headers: auth(session), agent: false }, (res) => {
        res.pause() // never reads
        resolve()
      }).on('error', () => {}).end()
      setTimeout(() => reject(new Error('no stream')), 2000)
    })
    for (let i = 0; i < 400 && server!.sessions()[0].streaming; i++) {
      prep = { ...prep, quests: quests.map((q) => ({ ...q, title: `Q${i}` })) }
      server!.changed()
      await new Promise((r) => setTimeout(r, 5))
    }
    expect(server!.sessions()).toMatchObject([{ characterId: 'c1', streaming: false }])
    const events = await openEvents(session)
    expect((await events.next()).type).toBe('view')
  })

  it('one address may hold only a few connections', async () => {
    await start({ maxPerAddress: 2 })
    const connect = () => new Promise<Socket>((resolve) => { const s = connectSocket(server!.port, '127.0.0.1', () => resolve(s)) })
    const closed = (s: Socket) => new Promise<void>((resolve) => s.on('close', () => resolve()))
    const a = await connect()
    const b = await connect()
    const c = await connect()
    c.on('error', () => {})
    await closed(c)
    a.destroy()
    await closed(a)
    await new Promise((r) => setTimeout(r, 50))
    expect((await join('WRONGXXX')).status).toBe(401)
    b.destroy()
  })

  it('a connection that sends no headers is closed after about 5 seconds', async () => {
    await start()
    const at = Date.now()
    const silent = connectSocket(server!.port, '127.0.0.1')
    const partial = connectSocket(server!.port, '127.0.0.1', () => partial.write('POST /v1/join HTTP/1.1\r\n'))
    await Promise.all([silent, partial].map((s) => new Promise<void>((resolve) => s.on('error', () => {}).on('close', () => resolve()))))
    expect(Date.now() - at).toBeLessThan(8000)
  }, 12_000)

  it('an oversized chunked body gets 413', async () => {
    await start()
    const status = await new Promise<number>((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port: server!.port, method: 'POST', path: '/v1/join', headers: { 'Content-Type': 'application/json' }, agent: false }, (res) => {
        res.resume()
        resolve(res.statusCode!)
      })
      req.on('error', reject)
      for (let i = 0; i < 4; i++) req.write('x'.repeat(600))
      req.end()
    })
    expect(status).toBe(413)
  })

  it('binds loopback for tests and all IPv4 interfaces otherwise', () => {
    expect(bindTarget({ DND_LIVE_TEST_LOOPBACK: '1' })).toEqual({ host: '127.0.0.1', ports: [0] })
    const real = bindTarget({})
    expect(real.host).toBe('0.0.0.0')
    expect(real.ports[0]).toBe(47474)
    expect(real.ports).toHaveLength(10)
  })

  describe('shared map', () => {
    const tok = (id: string, owner: string | null, col: number) => ({ id, label: id, color: '#112233', size: 1, col, row: 0, hidden: false, owner })
    const mapPrep = (): DmPrep => {
      let m = newMap('A', { id: 'a'.repeat(64) + '.png', width: 1000, height: 1000 }, 'a')
      m = addToken(addToken(revealAll(m, true), tok('mine', 'c1', 0)), tok('theirs', 'c2', 3))
      return shareMap({ ...emptyPrep(), maps: [m] }, 'a', true)
    }
    const baked = (): BakedPicture => ({ key: pictureKey(prep.maps![0]), id: 'b'.repeat(64) + '.jpg', width: 10, height: 10, data: '/9j/' })
    const frames = (e: { raw(): string }, type: string) => (e.raw().match(new RegExp(`"type":"${type}"`, 'g')) ?? []).length

    it('a shared map reaches the player with its picture first', async () => {
      prep = mapPrep()
      pictures = [baked()]
      await start()
      const e = await openEvents(await joined('c1'))
      expect((await e.next()).type).toBe('view')
      expect(await e.next()).toMatchObject({ type: 'picture', hash: 'b'.repeat(64), width: 10, height: 10, data: '/9j/' })
      expect(await e.next()).toMatchObject({ type: 'map', map: { picture: { id: 'b'.repeat(64) + '.jpg' }, tokens: [{ id: 'mine', mine: true }, { id: 'theirs', mine: false }] } })
      server!.changed()
      expect(frames(e, 'picture')).toBe(1)
      expect(frames(e, 'map')).toBe(1)
      prep = { ...prep, maps: [moveToken(prep.maps![0], 'mine', 1, 0)] }
      server!.changed()
      expect((await e.next()).type).toBe('map')
      expect(frames(e, 'picture')).toBe(1)
    })

    it('a stale picture is not sent', async () => {
      prep = mapPrep()
      pictures = [baked()]
      await start()
      const e = await openEvents(await joined('c1'))
      await e.next(); await e.next(); await e.next()
      prep = { ...prep, maps: [{ ...prep.maps![0], fog: { on: true, cells: '' } }] } // fog changed, picture still old
      server!.changed()
      expect(frames(e, 'picture')).toBe(1)
      expect(await e.next()).toEqual({ type: 'map', map: null }) // waiting: the old map is taken away, not left frozen
      pictures = [{ ...baked(), id: 'c'.repeat(64) + '.jpg' }]
      server!.changed()
      expect(await e.next()).toMatchObject({ type: 'picture', hash: 'c'.repeat(64) })
      expect((await e.next()).type).toBe('map')
    })

    it('a new stream with nothing shared gets an explicit no-map frame', async () => {
      prep = emptyPrep()
      await start()
      const e = await openEvents(await joined('c1'))
      expect((await e.next()).type).toBe('view')
      expect(await e.next()).toEqual({ type: 'map', map: null })
    })

    it('unsharing sends map null', async () => {
      prep = mapPrep()
      pictures = [baked()]
      await start()
      const e = await openEvents(await joined('c1'))
      await e.next(); await e.next(); await e.next()
      prep = shareMap(prep, 'a', false)
      server!.changed()
      expect(await e.next()).toEqual({ type: 'map', map: null })
    })

    it('a move of the player\'s own token is handed to the DM', async () => {
      prep = mapPrep()
      await start()
      const session = await joined('c1')
      expect((await send(session, { type: 'move', tokenId: 'mine', col: 2, row: 1 })).status).toBe(200)
      expect(moves).toEqual([['c1', 'mine', 2, 1]])
      const other = await send(session, { type: 'move', tokenId: 'theirs', col: 4, row: 0 })
      expect(other).toEqual({ status: 409, body: { error: 'That is not your token' } })
      expect(moves).toHaveLength(1)
      prep = setPlayersMove(prep, 'a', false)
      expect((await send(session, { type: 'move', tokenId: 'mine', col: 2, row: 1 })).status).toBe(409)
      expect(moves).toHaveLength(1)
    })

    it('the sixth move within one second gets 429', async () => {
      prep = mapPrep()
      await start()
      const session = await joined('c1')
      for (let i = 0; i < 5; i++) expect((await send(session, { type: 'move', tokenId: 'mine', col: i, row: 1 })).status).toBe(200)
      expect((await send(session, { type: 'move', tokenId: 'mine', col: 6, row: 1 })).status).toBe(429)
      clock += 1001
      expect((await send(session, { type: 'move', tokenId: 'mine', col: 6, row: 1 })).status).toBe(200)
    })
  })
})
