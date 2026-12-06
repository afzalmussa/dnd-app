// Makes or changes a scene: a name, and any of a wiki page, a song, ambience loops and a saved fight.
// A part that is no longer found stays chosen (marked "not found") until the DM changes it.

import { useEffect, useState } from 'react'
import type { MusicTrackInfo, SoundInfo } from '../../../shared/api'
import type { SavedEncounter, Scene } from '../../../shared/rules/dmPrep'
import { savedLinks, wikiPages } from './startScene'

type Link = { id: string; name: string; url: string }

export function SceneEditor({ scene, encounters, onSave, onClose }: { scene: Scene | null; encounters: SavedEncounter[]; onSave: (s: Scene) => void; onClose: () => void }) {
  const [draft, setDraft] = useState<Scene>(scene ?? { id: crypto.randomUUID(), name: '', page: null, music: null, loops: [], encounterId: null })
  const [pages, setPages] = useState<{ area: 'notes' | 'party'; path: string }[]>([])
  const [sounds, setSounds] = useState<SoundInfo[]>([])
  const [songs, setSongs] = useState<MusicTrackInfo[]>([])
  const [links] = useState(savedLinks)
  useEffect(() => {
    void wikiPages().then(setPages)
    void window.api.listSounds().then((l) => setSounds(l.filter((s) => s.loop))).catch(() => undefined)
    void window.api.listMusic().then(setSongs).catch(() => undefined)
  }, [])
  const set = (part: Partial<Scene>) => setDraft({ ...draft, ...part })
  const pageKey = (p: { area: string; path: string } | null) => (p ? `${p.area}/${p.path}` : '')
  const music: Link[] = [...links, ...songs.map((s) => ({ id: s.id, name: `${s.group}: ${s.name}`, url: s.url }))]
  const loops: Link[] = [...sounds, ...draft.loops.filter((l) => !sounds.some((s) => s.id === l.id))]
  const areaName = (a: string) => (a === 'notes' ? 'My Notes' : 'Party Wiki')

  return (
    <div className="modal-backdrop">
      <form className="modal levelup ask scene-editor" role="dialog" aria-label="Scene" onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}
        onSubmit={(e) => { e.preventDefault(); if (draft.name.trim()) onSave({ ...draft, name: draft.name.trim() }) }}>
        <h3>{scene ? 'Edit scene' : 'New scene'}</h3>
        <label>Name <input autoFocus type="text" className="text-input" value={draft.name} onChange={(e) => set({ name: e.target.value })} /></label>
        <label>Wiki page
          <select value={pageKey(draft.page)} onChange={(e) => { const v = e.target.value; const i = v.indexOf('/'); set({ page: v ? { area: v.slice(0, i) as 'notes' | 'party', path: v.slice(i + 1) } : null }) }}>
            <option value="">(none)</option>
            {draft.page && !pages.some((p) => pageKey(p) === pageKey(draft.page)) && <option value={pageKey(draft.page)}>{draft.page.path} (not found)</option>}
            {pages.map((p) => <option key={pageKey(p)} value={pageKey(p)}>{areaName(p.area)} / {p.path}</option>)}
          </select>
        </label>
        <label>Music
          <select value={draft.music?.id ?? ''} onChange={(e) => { const t = music.find((m) => m.id === e.target.value); set({ music: t ? { id: t.id, name: t.name, url: t.url } : null }) }}>
            <option value="">(none)</option>
            {draft.music && !music.some((m) => m.id === draft.music!.id) && <option value={draft.music.id}>{draft.music.name} (not found)</option>}
            {music.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
        <fieldset className="scene-loops">
          <legend>Ambience</legend>
          {loops.length === 0 && <span className="muted small">No looping sounds in the sound folder.</span>}
          {loops.map((l) => (
            <label key={l.id} className="checkbox">
              <input type="checkbox" checked={draft.loops.some((x) => x.id === l.id)}
                onChange={(e) => set({ loops: e.target.checked ? [...draft.loops, { id: l.id, name: l.name, url: l.url }] : draft.loops.filter((x) => x.id !== l.id) })} />
              {' '}{l.name}{!sounds.some((s) => s.id === l.id) && ' (not found)'}
            </label>
          ))}
        </fieldset>
        <label>Saved fight
          <select value={draft.encounterId ?? ''} onChange={(e) => set({ encounterId: e.target.value || null })}>
            <option value="">(none)</option>
            {draft.encounterId && !encounters.some((x) => x.id === draft.encounterId) && <option value={draft.encounterId}>(deleted)</option>}
            {encounters.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </label>
        <footer>
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="primary" disabled={!draft.name.trim()}>Save</button>
        </footer>
      </form>
    </div>
  )
}
