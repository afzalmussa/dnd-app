// Fights and scenes prepared before the session. Loading a fight replaces the enemies of the current fight;
// starting a scene starts its sounds, music, fight and wiki page at once.

import type { ReactNode } from 'react'
import { enemySummary, type DmPrep, type SavedEncounter, type Scene } from '../../../shared/rules/dmPrep'
import type { MonsterStats } from '../../../shared/rules/encounter'

export function PreparedTab({ prep, monsters, rating, loaded, onLoad, onDelete, onStart, onEditScene, onDeleteScene }: {
  prep: DmPrep
  monsters: Map<string, MonsterStats>
  rating: (enemyXp: number[]) => ReactNode
  loaded: boolean
  onLoad: (saved: SavedEncounter) => void
  onDelete: (saved: SavedEncounter) => void
  onStart: (scene: Scene) => void
  onEditScene: (scene: Scene | null) => void // null: a new scene
  onDeleteScene: (scene: Scene) => void
}) {
  const fightName = (id: string | null) => (id ? prep.encounters.find((e) => e.id === id)?.name ?? 'deleted fight' : null)
  return (
    <>
      <h4>Scenes <button className="small" disabled={!loaded} onClick={() => onEditScene(null)}>New scene…</button></h4>
      {prep.scenes.length === 0 && <p className="muted small">No scenes. A scene starts a wiki page, music, ambience and a saved fight in one click.</p>}
      <ul className="prepared-list scene-list">
        {prep.scenes.map((s) => (
          <li key={s.id}>
            <strong>{s.name}</strong>
            <span className="muted small">{[s.page?.path, s.music?.name, ...s.loops.map((l) => l.name), fightName(s.encounterId)].filter(Boolean).join(' · ') || 'nothing set'}</span>
            <span className="actions">
              <button className="primary small" onClick={() => onStart(s)}>Start</button>
              <button className="small" onClick={() => onEditScene(s)}>Edit</button>
              <button className="small danger" onClick={() => onDeleteScene(s)}>Delete</button>
            </span>
          </li>
        ))}
      </ul>
      <h4>Saved fights</h4>
      {prep.encounters.length === 0 && <p className="muted small">No saved fights. Build one on the Fight tab, then press Save fight…</p>}
      <ul className="prepared-list">
        {prep.encounters.map((s) => (
          <li key={s.id}>
            <strong>{s.name}</strong>
            <span>{enemySummary(s.enemies, monsters)}</span>
            <span className="small"><b>Total XP</b> {s.enemies.reduce((sum, e) => sum + e.xp, 0).toLocaleString()}</span>
            {rating(s.enemies.map((e) => e.xp))}
            <span className="actions">
              <button className="primary small" onClick={() => onLoad(s)}>Load</button>
              <button className="small danger" onClick={() => onDelete(s)}>Delete</button>
            </span>
          </li>
        ))}
      </ul>
    </>
  )
}
