// Starts a prepared scene in one click: its ambience loops, its music, its saved fight and its wiki page.
// A part that can no longer be found is skipped; the rest still starts, and the skipped parts are named.

import type { WikiTreeNode } from '../../../shared/api'
import { scenePlan, type DmPrep, type Scene } from '../../../shared/rules/dmPrep'
import { loadFight, type EncounterState } from '../../../shared/rules/encounter'
import { openInWiki } from '../wiki/WikiView'
import * as music from './musicEngine'
import * as sound from './soundEngine'

const files = (nodes: WikiTreeNode[] | null): string[] => (nodes ?? []).flatMap((n) => (n.type === 'file' ? [n.path] : files(n.children ?? [])))

// Every page in My Notes and the Party Wiki, as `${area}/${path}`.
export async function wikiPages(): Promise<{ area: 'notes' | 'party'; path: string }[]> {
  const areas = ['notes', 'party'] as const
  const trees = await Promise.all(areas.map((a) => window.api.wikiTree(a).catch(() => null)))
  return areas.flatMap((area, i) => files(trees[i]).map((path) => ({ area, path })))
}

export function savedLinks(): music.Track[] {
  try { const v = JSON.parse(localStorage.getItem('musicLinks') ?? '[]'); return Array.isArray(v) ? v : [] } catch { return [] }
}

// Returns the message for the DM: '' when every part started.
export async function startScene(scene: Scene, { prep, fight, setFight, onShowWiki }: {
  prep: DmPrep
  fight: EncounterState
  setFight: (s: EncounterState) => void
  onShowWiki: () => void
}): Promise<string> {
  const [pages, sounds, songs] = await Promise.all([
    wikiPages(), window.api.listSounds().catch(() => []), window.api.listMusic().catch(() => [])
  ])
  const links = savedLinks()
  const pageKeys = new Set(pages.map((p) => `${p.area}/${p.path}`))
  const { missing } = scenePlan(scene, {
    pages: pageKeys,
    sounds: new Set(sounds.map((s) => s.id)),
    encounters: new Set(prep.encounters.map((e) => e.id)),
    music: new Set([...links, ...songs].map((t) => t.id))
  })

  sound.stopAll()
  for (const l of scene.loops) if (sounds.some((s) => s.id === l.id)) sound.startLoop(l.id, l.url)

  if (scene.music) {
    const song = songs.find((s) => s.id === scene.music!.id)
    // A folder song plays on through its folder; a saved link through the saved links, as on the Sound tab.
    const list = song ? songs.filter((s) => s.group === song.group) : links
    const track = list.find((t) => t.id === scene.music!.id)
    if (track) void music.play({ id: track.id, name: track.name, url: track.url }, list.map((t) => ({ id: t.id, name: t.name, url: t.url })))
  }

  const saved = prep.encounters.find((e) => e.id === scene.encounterId)
  if (saved && (!fight.combatants.some((c) => !c.player) || confirm(`Replace the enemies in the current fight with "${saved.name}"?`))) setFight(loadFight(fight, saved))

  if (scene.page && pageKeys.has(`${scene.page.area}/${scene.page.path}`) && !openInWiki(scene.page.area, scene.page.path)) onShowWiki()

  return missing.length ? `Scene "${scene.name}" started without: ${missing.join(', ')} (not found).` : ''
}
