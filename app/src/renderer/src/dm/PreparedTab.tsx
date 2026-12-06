// Fights prepared before the session. Loading one replaces the enemies of the current fight.

import type { ReactNode } from 'react'
import { enemySummary, type DmPrep, type SavedEncounter } from '../../../shared/rules/dmPrep'
import type { MonsterStats } from '../../../shared/rules/encounter'

export function PreparedTab({ prep, monsters, rating, onLoad, onDelete }: {
  prep: DmPrep
  monsters: Map<string, MonsterStats>
  rating: (enemyXp: number[]) => ReactNode
  onLoad: (saved: SavedEncounter) => void
  onDelete: (saved: SavedEncounter) => void
}) {
  if (prep.encounters.length === 0) return <p className="muted small">No saved fights. Build one on the Fight tab, then press Save fight…</p>
  return (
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
  )
}
