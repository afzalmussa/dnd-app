// The three-column sheet under the top bar.

import { useState } from 'react'
import { wildShapeEffects } from '../../../shared/rules/companions'
import type { MonsterStats } from '../../../shared/rules/encounter'
import { StatBlock } from '../common/StatBlock'
import { useSheet } from '../SheetContext'
import { CombatTab } from '../tabs/CombatTab'
import { CompanionsTab } from '../tabs/CompanionsTab'
import { FeaturesTab } from '../tabs/FeaturesTab'
import { InventoryTab } from '../tabs/InventoryTab'
import { NotesTab } from '../tabs/NotesTab'
import { PartyTab } from '../tabs/PartyTab'
import { SpellsTab } from '../tabs/SpellsTab'
import { CampaignSync } from './CampaignSync'
import { LeftColumn } from './LeftColumn'
import { RightColumn } from './RightColumn'
import { TopBar, type LevelRun } from './TopBar'

const TABS = [
  { id: 'combat', title: 'Combat', component: CombatTab },
  { id: 'spells', title: 'Spells', component: SpellsTab },
  { id: 'inventory', title: 'Inventory', component: InventoryTab },
  { id: 'features', title: 'Features and Traits', component: FeaturesTab },
  { id: 'companions', title: 'Companions', component: CompanionsTab },
  { id: 'notes', title: 'Notes', component: NotesTab },
  { id: 'party', title: 'Party', component: PartyTab }
]

export function Sheet(run: LevelRun) {
  const [tab, setTab] = useState('combat')
  const Current = TABS.find((t) => t.id === tab)!.component
  const { character } = useSheet()
  // The Wild Shape form in use stays beside the sheet on every tab until closed. It is not saved.
  const [form, setForm] = useState<{ owner: string; block: MonsterStats } | null>(null)
  const shown = form?.owner === character.id ? form.block : null

  return (
    <div className="sheet">
      <CampaignSync />
      <TopBar {...run} />
      <div className="columns">
        <LeftColumn />
        <div className="column centre">
          <nav className="tabs" role="tablist">
            {TABS.map((t) => (
              <button key={t.id} role="tab" aria-selected={t.id === tab} className={t.id === tab ? 'active' : ''} onClick={() => setTab(t.id)}>
                {t.title}
              </button>
            ))}
          </nav>
          <Current onUseForm={(block) => setForm({ owner: character.id, block })} />
        </div>
        <div>
          {shown && (
            <aside className="wild-form" aria-label="Wild Shape form">
              <button className="small" onClick={() => setForm(null)}>Close form</button>
              <StatBlock block={shown} />
              {wildShapeEffects(character).map((e) => <p className="description" key={e.id}>{e.description}</p>)}
            </aside>
          )}
          <RightColumn />
        </div>
      </div>
    </div>
  )
}
