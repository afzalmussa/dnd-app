// What players get of a shared map: which map is shared, and (later) the view and move rules.
// Pure functions; each returns a new object and never mutates its input.

import type { DmPrep } from './dmPrep'
import type { GameMap } from './maps'

const withMaps = (prep: DmPrep, f: (m: GameMap) => GameMap): DmPrep => ({ ...prep, maps: (prep.maps ?? []).map(f) })

// One map is shared at a time. Turning it on keeps an earlier `move` choice, else starts with move on.
export function shareMap(prep: DmPrep, mapId: string, on: boolean): DmPrep {
  if (!prep.maps?.some((m) => m.id === mapId)) return prep
  return withMaps(prep, (m) => {
    if (m.id === mapId) return { ...m, players: { shared: on, move: m.players?.move ?? true } }
    return on && m.players ? { ...m, players: { ...m.players, shared: false } } : m
  })
}

export function setPlayersMove(prep: DmPrep, mapId: string, move: boolean): DmPrep {
  if (!prep.maps?.some((m) => m.id === mapId)) return prep
  return withMaps(prep, (m) => (m.id === mapId ? { ...m, players: { shared: m.players?.shared ?? false, move } } : m))
}

export const sharedMap = (prep: DmPrep): GameMap | null => prep.maps?.find((m) => m.players?.shared) ?? null
