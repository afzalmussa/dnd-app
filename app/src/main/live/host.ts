// The DM's live table: the only place holding the server. Every change goes through the live file,
// then a fresh view to the players and a fresh status to the window.

import { createHash, randomUUID } from 'node:crypto'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import type { LiveStatus } from '../../shared/api'
import { isPrivateAddress, LIMITS, PICTURE, parseGiftContent, type GiftContent } from '../../shared/live/protocol'
import { forgetGift, sendGift, splitToParty, stashAdd, stashRemove, type LiveData } from '../../shared/rules/partyLoot'
import { imageInfo } from '../mapImages'
import type { BakedPicture } from '../../shared/rules/playerMap'
import { prepFile, prepFolder, readPrepFile } from '../dmPrep'
import { PLAYER_EDITION } from '../edition'
import { partyIndex } from '../party'
import { activeCampaignId, loadSettings } from '../settings'
import { bindTarget, createLiveServer, type LiveServer } from './server'
import { activeLiveFile, liveFolder, mutateLive, readLiveFile } from './store'

let server: LiveServer | null = null
let starting: Promise<LiveServer> | null = null
let campaign: string | null = null // pinned while the table is open, so it never writes into another campaign
let notify: (status: LiveStatus) => void = () => {}

export const onLiveStatus = (f: (status: LiveStatus) => void): void => { notify = f }

let onMove: (m: { characterId: string; tokenId: string; col: number; row: number }) => void = () => {}
export const onLivePlayerMove = (f: typeof onMove): void => { onMove = f }

// The newest two baked map pictures, in memory only. Dropped when the table closes (and so on a campaign switch).
let pictures: BakedPicture[] = []

const liveFile = (): string => (campaign ? join(liveFolder(), `${campaign}.json`) : activeLiveFile())

export function dmOnly(): void {
  if (PLAYER_EDITION || loadSettings().role !== 'dm') throw new Error('Only the DM hosts the live table.')
}

// Renderer input is untrusted: ids must be short non-empty strings.
function id(v: unknown, what: string): string {
  if (typeof v !== 'string' || v === '' || v.length > LIMITS.id) throw new Error(`No ${what} given.`)
  return v
}

function partyId(v: unknown, party = partyIndex()): string {
  const who = id(v, 'character')
  if (!party.has(who)) throw new Error('That character is not in the DM folder.')
  return who
}

function addresses(port: number): string[] {
  if (bindTarget(process.env).host === '127.0.0.1') return [`127.0.0.1:${port}`]
  return Object.values(networkInterfaces()).flat()
    .filter((n) => n && (n.family === 'IPv4' || (n.family as unknown) === 4) && !n.internal && isPrivateAddress(n.address))
    .map((n) => `${n!.address}:${port}`)
}

export function liveStatus(): LiveStatus {
  dmOnly()
  const live = readLiveFile(liveFile())
  const sessions = server?.sessions() ?? []
  return {
    open: server !== null,
    code: server?.code() ?? '',
    addresses: server ? addresses(server.port) : [],
    joinsClosed: server?.joinsClosed() ?? false,
    party: [...partyIndex()].map(([characterId, name]) => {
      const s = sessions.find((x) => x.characterId === characterId)
      return { characterId, name, connected: s !== undefined, address: s?.address ?? null }
    }),
    stash: live.stash,
    gifts: live.gifts
  }
}

function pushStatus(): void {
  try {
    notify(liveStatus())
  } catch {
    // the next change tries again
  }
}

export async function liveStart(): Promise<LiveStatus> {
  dmOnly()
  if (!server) {
    starting ??= (async () => {
      const pinned = activeCampaignId()
      const { host, ports } = bindTarget(process.env)
      campaign = pinned
      try {
        return await createLiveServer({
          host,
          ports,
          party: partyIndex,
          prep: () => readPrepFile(prepFile(prepFolder(), pinned)),
          pictures: () => pictures,
          move: (characterId, tokenId, col, row) => onMove({ characterId, tokenId, col, row }),
          read: () => readLiveFile(liveFile()),
          mutate: (change) => mutateLive(liveFile(), change),
          onChange: pushStatus
        })
      } catch (e) {
        campaign = null
        throw e
      }
    })()
    try {
      server = await starting
    } finally {
      starting = null
    }
  }
  pushStatus()
  return liveStatus()
}

export async function liveStop(): Promise<void> {
  await starting?.catch(() => null)
  pictures = []
  const s = server
  if (!s) return
  server = null
  campaign = null
  await s.stop()
  pushStatus()
}

export function livePicture(key: unknown, bytes: unknown): void {
  dmOnly()
  if (typeof key !== 'string' || key.length > 16384) throw new Error('That picture has no valid key.')
  if (!(bytes instanceof Uint8Array)) throw new Error('No picture bytes given.')
  if (bytes.length > PICTURE.bytes) throw new Error('The picture for players is too big.')
  const info = imageInfo(bytes)
  if (!info || info.type !== 'jpg') throw new Error('The picture for players must be a JPEG.')
  if (info.width > PICTURE.side || info.height > PICTURE.side) throw new Error('The picture for players is too large in pixels.')
  const id = `${createHash('sha256').update(bytes).digest('hex')}.jpg`
  const baked: BakedPicture = { key, id, width: info.width, height: info.height, data: Buffer.from(bytes).toString('base64') }
  pictures = [baked, ...pictures.filter((p) => p.key !== key)].slice(0, 2)
  server?.changed()
}

// DM prep was saved: players see the new view.
export const liveChanged = (): void => server?.changed()

function change(f: (d: LiveData) => LiveData | null): LiveStatus {
  dmOnly()
  mutateLive(liveFile(), f) // a refused change throws here and writes nothing
  server?.changed()
  pushStatus()
  return liveStatus()
}

export function liveNewCode(): LiveStatus {
  dmOnly()
  server?.newCode()
  pushStatus()
  return liveStatus()
}

export function liveKick(characterId: unknown): LiveStatus {
  dmOnly()
  server?.kick(id(characterId, 'character'))
  pushStatus()
  return liveStatus()
}

export function liveStashAdd(add: unknown): LiveStatus {
  const raw = typeof add === 'object' && add !== null ? add as Record<string, unknown> : {}
  const content = parseGiftContent(Object.hasOwn(raw, 'item') ? { kind: 'item', item: raw.item } : { kind: 'coins', coins: raw.coins })
  if (!content || content.kind === 'condition') throw new Error('That cannot go in the stash: check the name, the amounts and the lengths.')
  return change((d) => stashAdd(d, content.kind === 'item' ? { item: content.item } : { coins: content.coins }, randomUUID()))
}

export function liveStashRemove(stashItemId: unknown): LiveStatus {
  const row = id(stashItemId, 'item')
  return change((d) => stashRemove(d, row))
}

export function liveSplit(characterIds: unknown): LiveStatus {
  if (!Array.isArray(characterIds)) throw new Error('Tick who shares the coins.')
  const party = partyIndex()
  const who = characterIds.map((c) => partyId(c, party))
  return change((d) => splitToParty(d, who, randomUUID, Date.now()))
}

export function liveSend(characterId: unknown, content: unknown): LiveStatus {
  const who = partyId(characterId)
  const gift: GiftContent | null = parseGiftContent(content)
  if (!gift) throw new Error('That cannot be sent: check the name, the amounts and the lengths.')
  return change((d) => sendGift(d, who, gift, randomUUID(), Date.now()))
}

// A gift for a connected character may be in flight, so it stays.
export function liveForget(giftId: unknown): LiveStatus {
  const gift = id(giftId, 'gift')
  dmOnly()
  const record = readLiveFile(liveFile()).gifts.find((g) => g.id === gift)
  if (record && server?.sessions().some((s) => s.characterId === record.characterId)) {
    throw new Error('That player is connected, so the gift may be on its way. Disconnect them first.')
  }
  return change((d) => forgetGift(d, gift))
}
