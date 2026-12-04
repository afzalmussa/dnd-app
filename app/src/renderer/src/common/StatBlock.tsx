// One creature's stat block as plain text, the same as the search shows it.

import type { MonsterStats } from '../../../shared/rules/encounter'
import { monsterText } from '../../../shared/rules/search'

export function StatBlock(props: { block: MonsterStats }) {
  return (
    <div className="stat-block">
      <h3>{props.block.name}</h3>
      <p className="search-text">{monsterText(props.block)}</p>
    </div>
  )
}
