// The player's side of the live table in the window. Held in App, so the link stays while the Wiki or
// Search is open. Gifts land on the open sheet through update(), like the campaign clock, so typed
// edits stay and the autosave writes both; the main process acknowledges a gift only after that save.

import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { LiveClientEvent, LiveResult } from '../../shared/api'
import { parseServerMessage, type PlayerView } from '../../shared/live/protocol'
import type { PlayerMap } from '../../shared/rules/playerMap'
import { applyGift } from '../../shared/rules/partyLoot'
import type { CharacterFile } from '../../shared/schema/character'
import { campaignKey } from './storedState'

type Status = LiveClientEvent & { type: 'status' }
// map and picture are kept in memory only: a reloaded window waits for the DM to send them again.
export interface LiveView { view: PlayerView | null; status: Status | null; seenAt: number | null; map: PlayerMap | null; picture: { id: string; src: string } | null }

// The last view is kept per campaign and checked again when read, since anything could have written it.
function cached(): LiveView {
  try {
    const saved = JSON.parse(localStorage.getItem(campaignKey('live.lastView')) ?? 'null') as { view?: unknown; seenAt?: unknown } | null
    const msg = parseServerMessage({ type: 'view', view: saved?.view })
    if (msg?.type === 'view' && typeof saved?.seenAt === 'number') return { view: msg.view, status: null, seenAt: saved.seenAt, map: null, picture: null }
  } catch { /* nothing kept */ }
  return { view: null, status: null, seenAt: null, map: null, picture: null }
}

let state: LiveView | null = null
let joined: string | null = null // the character the link was made for
const listeners = new Set<() => void>()
const current = (): LiveView => (state ??= cached())

function set(change: Partial<LiveView>): void {
  state = { ...current(), ...change }
  for (const l of listeners) l()
}

export function useLiveView(): LiveView {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, current)
}

export async function joinTable(address: string, code: string, characterId: string): Promise<LiveResult> {
  const result = await window.api.liveJoin(address, code, characterId)
  if (result.ok) joined = characterId
  return result
}

export function LiveSync({ character, update }: { character: CharacterFile; update: (change: (draft: CharacterFile) => void) => void }) {
  const id = useRef(character.id)
  id.current = character.id
  const apply = useRef(update)
  apply.current = update

  useEffect(() => window.api.onLiveEvent((e) => {
    if (e.type === 'status') set(e.state === 'closed' || e.state === 'reconnecting' ? { status: e, map: null, picture: null } : { status: e })
    else if (e.type === 'map') set({ map: e.map })
    else if (e.type === 'picture') set({ picture: { id: `${e.hash}.jpg`, src: `data:image/jpeg;base64,${e.data}` } })
    else if (e.type === 'view') {
      const seenAt = Date.now()
      set({ view: e.view, seenAt })
      try { localStorage.setItem(campaignKey('live.lastView'), JSON.stringify({ view: e.view, seenAt })) } catch { /* not kept */ }
    } else if (e.type === 'gift' && joined === id.current) {
      apply.current((c) => { applyGift(c, e.gift) }) // a gift the sheet already holds changes nothing
    }
  }), [])

  // A reloaded window loses `joined` while the main process may still hold the link.
  useEffect(() => { void window.api.liveLeave() }, [])

  // The link belongs to the open character: opening another one leaves the table.
  useEffect(() => () => {
    joined = null
    void window.api.liveLeave()
  }, [character.id])

  return null
}
