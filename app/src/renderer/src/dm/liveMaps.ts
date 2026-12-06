// The DM side of the shared map: bakes the fogged picture players get, sends it to the main process, and
// applies players' moves through prepStore.change so prep keeps one writer. Importing this file starts it
// (once). Only files under dm/ may import it, so the players' build never carries it.

import { useSyncExternalStore } from 'react'
import { checkPlayerMove, fogRects, pictureKey, pictureSize, PICTURE, sharedMap } from '../../../shared/rules/playerMap'
import type { GameMap } from '../../../shared/rules/maps'
import { changePrep, currentPrep, loadPrep, subscribePrep } from './prepStore'

export async function bakePicture(map: GameMap): Promise<Uint8Array> {
  const img = new Image()
  img.crossOrigin = 'anonymous' // without it the canvas is tainted and cannot be exported
  img.src = `map-image://img/${map.image.id}`
  await img.decode()
  const { width, height } = pictureSize(map)
  const bitmap = await createImageBitmap(img, { resizeWidth: width, resizeHeight: height, resizeQuality: 'high' })
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close()
  ctx.fillStyle = '#000'
  for (const r of fogRects(map, width, height)) ctx.fillRect(r.x, r.y, r.w, r.h)
  for (const quality of [0.85, 0.7, 0.5]) {
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality })
    if (blob.size <= PICTURE.bytes) return new Uint8Array(await blob.arrayBuffer())
  }
  throw new Error('This map is too detailed to share')
}

let status = ''
const watchers = new Set<() => void>()
const setStatus = (s: string) => { status = s; for (const w of watchers) w() }
export const useLiveMapStatus = (): string => useSyncExternalStore((w) => { watchers.add(w); return () => { watchers.delete(w) } }, () => status)

let sent = ''
let baking = false
let again = false

async function sync(): Promise<void> {
  if (baking) { again = true; return }
  const map = sharedMap(currentPrep())
  if (!map) { sent = ''; if (status) setStatus(''); return }
  const key = pictureKey(map)
  if (key === sent) return
  baking = true
  try {
    await window.api.livePicture(key, await bakePicture(map))
    sent = key
    setStatus('')
  } catch (e) {
    setStatus(e instanceof Error ? e.message : String(e))
  } finally {
    baking = false
    if (again) { again = false; void sync() }
  }
}

void loadPrep()
subscribePrep(() => void sync())
// A closed table forgets its pictures, so the next open sends this one again.
window.api.onLiveStatus((s) => { if (!s.open) sent = ''; else void sync() })
// shortcut: a failed move is dropped silently here; the player sees the server's check, not this one.
window.api.onLivePlayerMove((m) => { void changePrep((p) => { const r = checkPlayerMove(p, m.characterId, m.tokenId, m.col, m.row); return r.ok ? r.prep : p }) })
