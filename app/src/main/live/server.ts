// The DM's side of the live table: a small HTTP server on the local network. Players POST to join and
// send, and receive server-sent events. Every rule here is from the Security section of the stage 4a spec.

import { randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { claimItem, markDelivered, pendingFor, playerView, type LiveData } from '../../shared/rules/partyLoot'
import type { DmPrep } from '../../shared/rules/dmPrep'
import { checkPlayerMove, playerMap, type BakedPicture } from '../../shared/rules/playerMap'
import { DEFAULT_PORT, isPrivateAddress, LIMITS, normalizeCode, parseClientMessage, parseJoin, PROTOCOL, type ServerMessage } from '../../shared/live/protocol'

const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const MINUTE = 60_000
const ADDRESS_FAILS = 5 // wrong codes from one address within ADDRESS_WINDOW before it waits ADDRESS_WAIT
const ADDRESS_WINDOW = 10 * MINUTE
const ADDRESS_WAIT = 5 * MINUTE
const SERVER_FAILS = 30 // wrong codes since the code was made before all joins stop
const KEEP_ALIVE = 20_000
const MAX_BUFFERED = 2 * LIMITS.event // unsent bytes a stream may hold before it is dropped (a reader that stopped reading)
const MAX_PER_ADDRESS = 14 // open connections from one address: a join, a stream and a few sends fit easily

export function bindTarget(env: NodeJS.ProcessEnv): { host: string; ports: number[] } {
  if (env.DND_LIVE_TEST_LOOPBACK === '1') return { host: '127.0.0.1', ports: [0] }
  return { host: '0.0.0.0', ports: Array.from({ length: 10 }, (_, i) => DEFAULT_PORT + i) }
}

export function makeJoinCode(): string {
  return Array.from({ length: 8 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('')
}

export interface LiveServerDeps {
  host: string
  ports: number[]
  party(): Map<string, string>
  prep(): DmPrep
  read(): LiveData
  pictures(): BakedPicture[]
  move(characterId: string, tokenId: string, col: number, row: number): void
  mutate(change: (d: LiveData) => LiveData | null): LiveData | null
  onChange(): void
  allowAddress?(ip: string): boolean
  now?(): number
  newId?(): string
  maxBuffered?: number
  maxPerAddress?: number
}

export interface LiveSessionInfo { characterId: string; name: string; address: string; streaming: boolean }

export interface LiveServer {
  port: number
  code(): string
  newCode(): void
  joinsClosed(): boolean
  sessions(): LiveSessionInfo[]
  changed(): void
  kick(characterId: string): void
  stop(): Promise<void>
}

interface Session {
  id: string
  secret: string
  characterId: string
  name: string
  address: string
  stream: { res: ServerResponse; sent: Set<string>; lastView: string; lastPicture: string; lastMap: string } | null
  moves: number[] // times of this session's moves in the last second
}

class Refused extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

const same = (a: string, b: string): boolean => {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

const BASE_HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }

function reply(res: ServerResponse, status: number, body: object, extra: Record<string, string> = {}): void {
  if (res.headersSent) return void res.destroy()
  res.writeHead(status, { ...BASE_HEADERS, 'Content-Type': 'application/json', ...extra })
  res.end(JSON.stringify(body))
}

// Resolves null once the body passes `limit` bytes.
function readBody(req: IncomingMessage, limit: number): Promise<string | null> {
  if (Number(req.headers['content-length']) > limit) return Promise.resolve(null)
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) {
        req.removeAllListeners('data')
        resolve(null)
      } else chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

async function readJson(req: IncomingMessage, limit: number): Promise<unknown> {
  const type = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase()
  if (type !== 'application/json') throw new Refused(415, 'Send JSON.')
  const text = await readBody(req, limit)
  if (text === null) throw new Refused(413, 'That is too big.')
  try {
    return JSON.parse(text)
  } catch {
    throw new Refused(400, 'That is not JSON.')
  }
}

export async function createLiveServer(deps: LiveServerDeps): Promise<LiveServer> {
  const allow = deps.allowAddress ?? isPrivateAddress
  const now = deps.now ?? Date.now
  const newId = deps.newId ?? randomUUID
  const maxBuffered = deps.maxBuffered ?? MAX_BUFFERED
  const maxPerAddress = deps.maxPerAddress ?? MAX_PER_ADDRESS
  const connections = new Map<string, number>()
  let code = makeJoinCode()
  let serverFails = 0
  const addressFails = new Map<string, number[]>()
  const sessions = new Map<string, Session>()

  // A stream that is not being read is dropped; the session stays, so the player's app reconnects.
  function write(s: Session, text: string): void {
    const res = s.stream?.res
    if (!res || res.destroyed) return
    res.write(text)
    if (res.writableLength > maxBuffered) res.destroy()
  }

  const send = (s: Session, message: ServerMessage): void => write(s, `data: ${JSON.stringify(message)}\n\n`)

  // A fresh view to every open stream, then each gift that stream has not had yet.
  function push(): void {
    let prep: DmPrep, live: LiveData
    try {
      prep = deps.prep()
      live = deps.read()
    } catch {
      return // the next change tries again
    }
    let pictures: BakedPicture[] = []
    try {
      pictures = deps.pictures()
    } catch {
      // no pictures: a shared map just waits
    }
    const frames = new Map<string, string>() // one picture frame per push, whoever needs it
    const names = [...sessions.values()].map((s) => s.name)
    for (const s of sessions.values()) {
      if (!s.stream) continue
      const view = JSON.stringify({ type: 'view', view: playerView(prep, live, s.name, names) })
      if (view !== s.stream.lastView) {
        s.stream.lastView = view
        write(s, `data: ${view}\n\n`)
      }
      const pm = playerMap(prep, pictures, s.characterId)
      {
        // Ruling: while the picture is not ready ('wait') players get no map, never the old one frozen.
        if (pm.kind === 'ready' && pm.picture.id !== s.stream.lastPicture) {
          let frame = frames.get(pm.picture.id)
          if (frame === undefined) {
            const { id: pid, width, height, data } = pm.picture
            frame = `data: ${JSON.stringify({ type: 'picture', hash: pid.replace(/\.jpg$/, ''), width, height, data })}\n\n`
            frames.set(pid, frame)
          }
          s.stream.lastPicture = pm.picture.id
          write(s, frame)
        }
        const mapFrame = JSON.stringify({ type: 'map', map: pm.kind === 'ready' ? pm.map : null })
        if (s.stream && mapFrame !== s.stream.lastMap) {
          s.stream.lastMap = mapFrame
          write(s, `data: ${mapFrame}\n\n`)
        }
      }
      for (const gift of pendingFor(live, s.characterId)) {
        if (!s.stream || s.stream.sent.has(gift.id)) continue
        s.stream.sent.add(gift.id)
        send(s, { type: 'gift', gift })
      }
    }
  }

  function endSession(s: Session, reason: string | null): void {
    if (reason !== null) send(s, { type: 'bye', reason })
    const res = s.stream?.res
    res?.end(() => res.destroy()) // end flushes the bye, destroy then frees the socket
    s.stream = null
    sessions.delete(s.id)
  }

  function changedSessions(): void {
    push()
    deps.onChange()
  }

  function addressBlocked(address: string): boolean {
    for (const [a, times] of addressFails) { // forget old failures, so the map stays small
      const recent = times.filter((t) => now() - t < ADDRESS_WINDOW)
      if (recent.length) addressFails.set(a, recent)
      else addressFails.delete(a)
    }
    const recent = addressFails.get(address) ?? []
    return recent.length >= ADDRESS_FAILS && now() - recent[recent.length - 1] < ADDRESS_WAIT
  }

  function authorize(req: IncomingMessage, address: string): Session {
    const m = /^Bearer ([0-9a-f]+)\.([0-9a-f]+)$/.exec(req.headers.authorization ?? '')
    const s = m ? sessions.get(m[1]) : undefined
    if (!s || !same(s.secret, m![2]) || s.address !== address) throw new Refused(401, 'Join the table again.')
    return s
  }

  async function join(req: IncomingMessage, res: ServerResponse, address: string): Promise<void> {
    const request = parseJoin(await readJson(req, LIMITS.joinBody))
    if (!request) throw new Refused(400, 'That join request cannot be read.')
    if (request.protocol !== PROTOCOL) throw new Refused(400, 'Update Heroes Toolbox / DMs Toolbox so both match.')
    if (serverFails >= SERVER_FAILS) throw new Refused(429, 'Too many wrong codes. Ask the DM for a new code.')
    if (addressBlocked(address)) throw new Refused(429, 'Too many wrong codes. Wait 5 minutes.')
    if (!same(normalizeCode(request.code), code)) {
      serverFails++
      addressFails.set(address, [...(addressFails.get(address) ?? []), now()])
      throw new Refused(401, 'That code is wrong.')
    }
    const name = deps.party().get(request.characterId)
    if (name === undefined) throw new Refused(403, 'That character is not in the DM\'s folder.')
    const old = [...sessions.values()].find((s) => s.characterId === request.characterId)
    // A seat with no open stream, joined again from the same address, is a player app that crashed or restarted.
    if (old && (old.stream || old.address !== address)) throw new Refused(409, 'That character is already at the table.')
    if (old) endSession(old, null)
    if (sessions.size >= LIMITS.players) throw new Refused(503, 'The table is full.')
    const s: Session = { id: randomBytes(16).toString('hex'), secret: randomBytes(32).toString('hex'), characterId: request.characterId, name, address, stream: null, moves: [] }
    sessions.set(s.id, s)
    reply(res, 200, { session: `${s.id}.${s.secret}` })
    changedSessions()
  }

  function events(req: IncomingMessage, res: ServerResponse, address: string): void {
    const s = authorize(req, address)
    s.stream?.res.destroy() // the old reader may have stopped reading, so ending it politely could wait forever
    res.writeHead(200, { ...BASE_HEADERS, 'Content-Type': 'text/event-stream' })
    const stream = { res, sent: new Set<string>(), lastView: '', lastPicture: '', lastMap: '' } // '' so a new stream always gets a map frame, even no map
    s.stream = stream
    res.on('close', () => {
      if (s.stream !== stream) return
      s.stream = null
      deps.onChange()
    })
    changedSessions()
  }

  async function message(req: IncomingMessage, res: ServerResponse, address: string): Promise<void> {
    const s = authorize(req, address)
    const msg = parseClientMessage(await readJson(req, LIMITS.sendBody))
    if (!msg) throw new Refused(400, 'That message cannot be read.')
    if (msg.type === 'leave') {
      endSession(s, null)
      reply(res, 200, { ok: true })
      changedSessions()
      return
    }
    if (msg.type === 'move') {
      const t = now()
      s.moves = s.moves.filter((x) => t - x < 1000)
      if (s.moves.length >= LIMITS.movesPerSecond) throw new Refused(429, 'Slow down.')
      s.moves.push(t)
      const check = checkPlayerMove(deps.prep(), s.characterId, msg.tokenId, msg.col, msg.row)
      if (!check.ok) throw new Refused(409, check.error)
      deps.move(s.characterId, msg.tokenId, msg.col, msg.row)
      reply(res, 200, { ok: true }) // no push here: the DM's save pushes
      return
    }
    const changed = msg.type === 'ack'
      ? deps.mutate((d) => d.gifts.some((g) => g.characterId === s.characterId && g.status === 'pending' && msg.giftIds.includes(g.id))
        ? markDelivered(d, s.characterId, msg.giftIds)
        : null)
      : deps.mutate((d) => claimItem(d, msg.stashItemId, s.characterId, newId(), now()))
    if (!changed && msg.type === 'claim') throw new Refused(409, 'Someone else took that.')
    reply(res, 200, { ok: true })
    if (changed) changedSessions() // a message that changed nothing pushes nothing
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const address = req.socket.remoteAddress ?? ''
    req.socket.setTimeout(0)
    try {
      // A browser always sends one of these, so no web page can reach the table.
      if (req.headers.origin !== undefined || req.headers['sec-fetch-site'] !== undefined) throw new Refused(403, 'Browsers cannot join.')
      const route = `${req.method} ${req.url}`
      if (route === 'POST /v1/join') await join(req, res, address)
      else if (route === 'GET /v1/events') events(req, res, address)
      else if (route === 'POST /v1/send') await message(req, res, address)
      else throw new Refused(404, 'Not found.')
    } catch (e) {
      const status = e instanceof Refused ? e.status : 500
      // Other errors may name paths on the DM's PC, so they stay here.
      const error = e instanceof Refused ? e.message : 'The DM\'s app could not do that.'
      if (status === 413) {
        reply(res, status, { error }, { Connection: 'close' })
        res.on('finish', () => req.destroy())
      } else reply(res, status, { error })
    }
  }

  // Node checks the timeouts every connectionsCheckingInterval (30 s by default), so 1 s makes them hold.
  const server = createServer({ maxHeaderSize: 8192, requestTimeout: 10_000, headersTimeout: 5_000, connectionsCheckingInterval: 1_000 }, (req, res) => void handle(req, res))
  server.maxConnections = 40
  server.on('connection', (socket) => {
    const address = socket.remoteAddress ?? ''
    const open = connections.get(address) ?? 0
    if (!allow(address) || open >= maxPerAddress) return void socket.destroy()
    connections.set(address, open + 1)
    // headersTimeout only starts at the first byte, so a silent connection is closed here; handle() clears it.
    socket.setTimeout(5_000, () => socket.destroy())
    socket.on('close', () => {
      const left = (connections.get(address) ?? 1) - 1
      if (left > 0) connections.set(address, left)
      else connections.delete(address)
    })
  })

  for (const [i, port] of deps.ports.entries()) {
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(port, deps.host, () => {
          server.off('error', reject)
          resolve()
        })
      })
      break
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE' || i === deps.ports.length - 1) throw e
    }
  }

  const keepAlive = setInterval(() => {
    for (const s of sessions.values()) write(s, ': keep-alive\n\n')
  }, KEEP_ALIVE)
  keepAlive.unref()

  return {
    port: (server.address() as AddressInfo).port,
    code: () => code,
    newCode: () => {
      code = makeJoinCode()
      serverFails = 0
      deps.onChange()
    },
    joinsClosed: () => serverFails >= SERVER_FAILS,
    sessions: () => [...sessions.values()].map((s) => ({ characterId: s.characterId, name: s.name, address: s.address, streaming: s.stream !== null })),
    changed: push,
    kick: (characterId) => {
      const s = [...sessions.values()].find((x) => x.characterId === characterId)
      if (!s) return
      endSession(s, 'The DM disconnected you.')
      changedSessions()
    },
    stop: () => {
      clearInterval(keepAlive)
      for (const s of [...sessions.values()]) endSession(s, 'The DM closed the table.')
      return new Promise<void>((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      })
    }
  }
}
