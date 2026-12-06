// The player's side of the live table: joins the DM's app, reads its server-sent events, and
// acknowledges a gift only once a saved sheet holds it. The page never touches the network.

import { createHash } from 'node:crypto'
import { request } from 'node:http'
import { cleanText, LIMITS, normalizeCode, parseClientMessage, parseHostInput, parseServerMessage, PROTOCOL, type ClientMessage } from '../../shared/live/protocol'
import type { LiveClientEvent } from '../../shared/api'
import type { CharacterFile } from '../../shared/schema/character'

export type { LiveClientEvent }

type Result = { ok: true } | { ok: false; error: string }

export interface LiveClient {
  join(address: string, code: string, characterId: string): Promise<Result>
  leave(): Promise<void>
  claim(stashItemId: string): Promise<Result>
  move(tokenId: string, col: number, row: number): Promise<Result>
  saved(character: CharacterFile): void
  // A sheet read from disk: it replaces what was saved, and a gift it lacks that is not yet acknowledged is asked for again.
  loaded(character: CharacterFile): void
  characterId(): string | null
}

const FIRST_RETRY = 1_000
const LAST_RETRY = 15_000
const MAX_INVALID = 20 // unreadable events in a row before the link is closed
const STREAM_SILENCE = 60_000 // the DM's app sends a keep-alive every 20 s
const REMEMBERED_GIFTS = 200 // as many gift ids as a sheet keeps; the server sends no more at once
const JOIN_ERRORS: Record<number, string> = {
  401: 'Wrong code',
  403: 'Your character is not in the DM\'s folder: press Send to DM',
  409: 'Already connected from another PC',
  429: 'Too many tries: wait 5 minutes',
  503: 'The table is full'
}

interface Reply { status: number; body: Record<string, unknown> | null }

// One request to the DM's app. Null when it cannot be reached. A reply over LIMITS.reply is cut off.
function call(target: { host: string; port: number }, method: 'GET' | 'POST', path: string, session: string | null, body: unknown, timeout = 10_000): Promise<Reply | null> {
  return new Promise((resolve) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (session) headers.Authorization = `Bearer ${session}`
    const req = request({ host: target.host, port: target.port, method, path, headers, agent: false }, (res) => {
      const chunks: Buffer[] = []
      let size = 0
      res.on('data', (c: Buffer) => {
        size += c.length
        if (size > LIMITS.reply) return void req.destroy()
        chunks.push(c)
      })
      res.on('end', () => {
        let parsed: unknown = null
        try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { /* not JSON */ }
        resolve({ status: res.statusCode ?? 0, body: typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null })
      })
      res.on('close', () => resolve(null)) // cut off before the end; after a resolve this does nothing
    })
    req.setTimeout(timeout, () => req.destroy())
    req.on('error', () => resolve(null))
    req.end(body === undefined ? undefined : JSON.stringify(body))
  })
}

export function createLiveClient(onEvent: (e: LiveClientEvent) => void): LiveClient {
  let target: { host: string; port: number } | null = null
  let session: string | null = null
  let character: string | null = null
  let streamRequest: ReturnType<typeof request> | null = null
  let retry: NodeJS.Timeout | null = null
  let delay = FIRST_RETRY
  let link = 0 // bumped on every join and close, so callbacks of an older link do nothing
  const received = new Set<string>() // gift ids from this link not yet acknowledged
  const toAck = new Set<string>() // received and saved, waiting for an ack to go through
  // liveGifts of each character's newest saved sheet. Kept across links, so a gift saved while the table was gone is acked on the resend.
  const lastSaved = new Map<string, Set<string>>()
  let acking = false

  function stopStream(): void {
    if (retry) clearTimeout(retry)
    retry = null
    streamRequest?.destroy()
    streamRequest = null
  }

  // Ends the link. `tellServer` frees the character's seat at the table.
  function close(reason: string, tellServer: boolean): void {
    if (!session) return
    if (tellServer && target) void call(target, 'POST', '/v1/send', session, { type: 'leave' }, 2_000)
    link++
    stopStream()
    session = null
    character = null
    received.clear()
    toAck.clear()
    onEvent({ type: 'status', state: 'closed', reason })
  }

  // Sends waiting acks, LIMITS.ackIds at a time; what fails stays for the next save or reconnect.
  async function flushAcks(): Promise<void> {
    if (acking) return
    acking = true
    try {
      while (session && target && toAck.size) {
        const ids = [...toAck].slice(0, LIMITS.ackIds)
        const r = await call(target, 'POST', '/v1/send', session, { type: 'ack', giftIds: ids } satisfies ClientMessage)
        if (r?.status !== 200) break
        for (const id of ids) {
          toAck.delete(id)
          received.delete(id)
        }
      }
    } finally {
      acking = false
    }
  }

  function scheduleReconnect(mine: number): void {
    if (mine !== link || retry) return
    stopStream()
    onEvent({ type: 'status', state: 'reconnecting' })
    retry = setTimeout(() => {
      retry = null
      if (mine === link) openStream()
    }, delay)
    delay = Math.min(delay * 2, LAST_RETRY)
  }

  function handle(frame: string): 'ok' | 'invalid' | 'skip' {
    const data = frame.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(l.startsWith('data: ') ? 6 : 5))
    if (!data.length) return 'skip' // a keep-alive comment
    let raw: unknown
    try { raw = JSON.parse(data.join('\n')) } catch { return 'invalid' }
    const msg = parseServerMessage(raw)
    if (!msg) return 'invalid'
    if (msg.type === 'bye') {
      close(msg.reason || 'The DM closed the table.', false)
      return 'ok'
    }
    // Bytes that are not a JPEG with the stated hash are never passed on.
    if (msg.type === 'picture') {
      const bytes = Buffer.from(msg.data, 'base64')
      if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff || createHash('sha256').update(bytes).digest('hex') !== msg.hash) return 'invalid'
    }
    if (msg.type === 'gift') {
      received.add(msg.gift.id)
      if (received.size > REMEMBERED_GIFTS) received.delete(received.values().next().value!) // the oldest
      if (character && lastSaved.get(character)?.has(msg.gift.id)) { // already on the saved sheet: a resend after a lost ack
        toAck.add(msg.gift.id)
        void flushAcks()
      }
    }
    onEvent(msg)
    return 'ok'
  }

  function openStream(): void {
    if (!session || !target) return
    const mine = link
    const req = request({ host: target.host, port: target.port, method: 'GET', path: '/v1/events', headers: { Authorization: `Bearer ${session}`, 'Content-Type': 'application/json' }, agent: false }, (res) => {
      if (mine !== link) return void res.destroy()
      if (res.statusCode === 401) {
        res.resume()
        return close('The DM\'s app no longer knows this session: join again.', false)
      }
      if (res.statusCode !== 200) {
        res.resume()
        return scheduleReconnect(mine)
      }
      delay = FIRST_RETRY
      onEvent({ type: 'status', state: 'connected' })
      void flushAcks()
      let buffer = ''
      let bytes = 0
      let scanned = 0
      let invalid = 0
      res.setEncoding('utf8')
      res.on('data', (chunk: string) => {
        buffer += chunk
        bytes += Buffer.byteLength(chunk)
        let at: number
        while ((at = buffer.indexOf('\n\n', scanned)) >= 0) {
          const frame = buffer.slice(0, at)
          buffer = buffer.slice(at + 2)
          scanned = 0
          bytes = Buffer.byteLength(buffer)
          if (Buffer.byteLength(frame) > LIMITS.event) return close('The DM\'s app sent too much at once.', true)
          const result = handle(frame)
          if (mine !== link) return
          invalid = result === 'invalid' ? invalid + 1 : result === 'ok' ? 0 : invalid
          if (invalid >= MAX_INVALID) return close('The DM\'s app sent messages that could not be read. Update both apps.', true)
        }
        scanned = Math.max(0, buffer.length - 1)
        if (bytes > LIMITS.event) close('The DM\'s app sent too much at once.', true)
      })
      res.on('close', () => scheduleReconnect(mine))
      res.on('error', () => scheduleReconnect(mine))
    })
    streamRequest = req
    req.setTimeout(STREAM_SILENCE, () => req.destroy())
    req.on('error', () => scheduleReconnect(mine))
    req.end()
  }

  function saved(c: CharacterFile): Set<string> | null {
    if (!c || typeof c.id !== 'string') return null
    const ids = new Set(Array.isArray(c.liveGifts) ? c.liveGifts.filter((x) => typeof x === 'string') : [])
    lastSaved.set(c.id, ids)
    if (!session || c.id !== character) return null
    for (const id of received) if (ids.has(id)) toAck.add(id)
    void flushAcks()
    return ids
  }

  return {
    async join(address, code, characterId) {
      const host = typeof address === 'string' ? parseHostInput(address) : null
      if (!host) return { ok: false, error: 'Type the DM\'s address as shown on their screen, like 192.168.1.20:47474' }
      if (typeof code !== 'string' || !cleanText(code, LIMITS.name)) return { ok: false, error: 'Type the code' }
      if (typeof characterId !== 'string' || !cleanText(characterId, LIMITS.id)) return { ok: false, error: 'Open a character first' }
      close('You left the table.', true)
      const mine = ++link
      const r = await call(host, 'POST', '/v1/join', null, { protocol: PROTOCOL, code: normalizeCode(code), characterId })
      if (mine !== link) return { ok: false, error: 'Joining again' }
      if (!r) return { ok: false, error: `Could not reach the DM's app at ${host.host}:${host.port}` }
      const id = r.body?.session
      if (r.status !== 200 || typeof id !== 'string' || !/^[0-9a-f]{1,64}\.[0-9a-f]{1,128}$/.test(id)) {
        const said = cleanText(r.body?.error, LIMITS.text)
        return { ok: false, error: JOIN_ERRORS[r.status] ?? (said || `The DM's app refused (${r.status})`) }
      }
      target = host
      session = id
      character = characterId
      delay = FIRST_RETRY
      openStream()
      return { ok: true }
    },

    async leave() {
      if (!session || !target) {
        link++ // a join still waiting for its answer does not connect
        return
      }
      const [at, id] = [target, session]
      close('You left the table.', false)
      await call(at, 'POST', '/v1/send', id, { type: 'leave' }, 2_000)
    },

    async claim(stashItemId) {
      const msg = parseClientMessage({ type: 'claim', stashItemId })
      if (!msg) return { ok: false, error: 'That item cannot be taken' }
      if (!session || !target) return { ok: false, error: 'Not connected' }
      const r = await call(target, 'POST', '/v1/send', session, msg)
      if (r?.status === 200) return { ok: true }
      if (r?.status === 409) return { ok: false, error: 'Someone else took that' }
      return { ok: false, error: r ? `The DM's app refused (${r.status})` : 'Could not reach the DM\'s app' }
    },

    async move(tokenId, col, row) {
      const msg = parseClientMessage({ type: 'move', tokenId, col, row })
      if (!msg) return { ok: false, error: 'That move is not possible' }
      if (!session || !target) return { ok: false, error: 'Not connected' }
      const r = await call(target, 'POST', '/v1/send', session, msg)
      if (r?.status === 200) return { ok: true }
      if (r?.status === 409) return { ok: false, error: cleanText(r.body?.error, LIMITS.text) || "The DM's app refused that move" }
      if (r?.status === 429) return { ok: false, error: 'Slow down' }
      return { ok: false, error: r ? `The DM's app refused (${r.status})` : "Could not reach the DM's app" }
    },

    saved(c) {
      saved(c)
    },

    loaded(c) {
      const ids = saved(c)
      if (!ids || [...received].every((id) => ids.has(id))) return
      // A fresh stream gets every pending gift again; callbacks of the old one see a new link and do nothing.
      link++
      stopStream()
      openStream()
    },

    characterId: () => character
  }
}
