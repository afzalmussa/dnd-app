// Quests and NPCs. Players on the live table see the ones ticked Revealed: the title or name,
// the status, and "What the players know". DM notes never leave this PC.

import { useState } from 'react'
import { LIMITS, type QuestStatus } from '../../../shared/live/protocol'
import type { DmPrep, Npc, Quest } from '../../../shared/rules/dmPrep'
import { NameDialog } from '../common/Inputs'
import { campaignKey, useStoredState } from '../storedState'
import type { useDmPrep } from './prepStore'
import { useDraft } from './useDraft'

const STATUSES: Record<QuestStatus, string> = { active: 'Active', done: 'Done', failed: 'Failed' }
type Kind = 'quests' | 'npcs'
type Patch = Partial<Quest> & Partial<Npc>

export function StoryTab({ prep, change, loaded }: { prep: DmPrep; change: ReturnType<typeof useDmPrep>['change']; loaded: boolean }) {
  const [chosen, setChosen] = useStoredState(campaignKey('story.entry'), '')
  const [naming, setNaming] = useState<Kind | null>(null)
  const quests = prep.quests ?? []
  const npcs = prep.npcs ?? []
  const quest = quests.find((q) => q.id === chosen)
  const npc = npcs.find((n) => n.id === chosen)
  const kind: Kind = quest ? 'quests' : 'npcs'
  const entry: Quest | Npc | undefined = quest ?? npc

  function create(value: string) {
    const base = { id: crypto.randomUUID(), revealed: false, text: '', dmNotes: '' }
    if (naming === 'quests') void change((p) => ({ ...p, quests: [...(p.quests ?? []), { ...base, title: value, status: 'active' }] }))
    else void change((p) => ({ ...p, npcs: [...(p.npcs ?? []), { ...base, name: value }] }))
    setChosen(base.id)
    setNaming(null)
  }

  function update(list: Kind, id: string, patch: Patch) {
    void change((p) => ({ ...p, [list]: (p[list] ?? []).map((x) => (x.id === id ? { ...x, ...patch } : x)) }))
  }

  function remove(list: Kind, id: string, label: string) {
    if (confirm(`Delete "${label}"?`)) void change((p) => ({ ...p, [list]: (p[list] ?? []).filter((x) => x.id !== id) }))
  }

  const row = (id: string, label: string, revealed: boolean, extra = '') => (
    <button key={id} className={`link-row ${id === chosen ? 'on' : ''}`} aria-pressed={id === chosen} onClick={() => setChosen(id)}>
      {label || '(blank)'} <span className="muted small">{[extra, revealed ? 'revealed' : 'hidden'].filter(Boolean).join(' · ')}</span>
    </button>
  )

  return (
    <div className="story">
      <div className="table-list">
        <h4>Quests</h4>
        <button className="primary small" disabled={!loaded} onClick={() => setNaming('quests')}>New quest…</button>
        {quests.map((q) => row(q.id, q.title, q.revealed, STATUSES[q.status]))}
        <h4>NPCs</h4>
        <button className="primary small" disabled={!loaded} onClick={() => setNaming('npcs')}>New NPC…</button>
        {npcs.map((n) => row(n.id, n.name, n.revealed))}
      </div>
      {entry
        ? <Entry key={entry.id} quest={quest} npc={npc} onChange={(patch) => update(kind, entry.id, patch)} onDelete={() => remove(kind, entry.id, quest?.title ?? npc!.name)} />
        : <p className="muted small">Pick a quest or NPC, or make a new one. New ones are hidden from the players until you tick Revealed.</p>}
      {naming && <NameDialog title={naming === 'quests' ? 'New quest' : 'New NPC'} label={naming === 'quests' ? 'Quest title' : 'NPC name'} onSave={create} onClose={() => setNaming(null)} />}
    </div>
  )
}

function Entry({ quest, npc, onChange, onDelete }: { quest?: Quest; npc?: Npc; onChange: (patch: Patch) => void; onDelete: () => void }) {
  const entry = (quest ?? npc)!
  const name = useDraft(quest ? quest.title : npc!.name, (v) => onChange(quest ? { title: v } : { name: v }))
  const text = useDraft(entry.text, (v) => onChange({ text: v }))
  const notes = useDraft(entry.dmNotes, (v) => onChange({ dmNotes: v }))
  return (
    <div className="story-entry">
      <div className="play-controls">
        <label>{quest ? 'Title' : 'Name'}<input type="text" className="text-input" maxLength={LIMITS.name} {...name} /></label>
        {quest && <label>Status<select value={quest.status} onChange={(e) => onChange({ status: e.target.value as QuestStatus })}>
          {Object.entries(STATUSES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select></label>}
        <label className="checkbox"><input type="checkbox" checked={entry.revealed} onChange={(e) => onChange({ revealed: e.target.checked })} /> Revealed</label>
        <button className="small danger" onClick={onDelete}>Delete</button>
      </div>
      <label>What the players know<textarea aria-label="What the players know" rows={8} {...text} /></label>
      {text.value.length > LIMITS.text && <p className="warning small">Players see only the first {LIMITS.text} characters.</p>}
      <label>DM notes (never sent)<textarea aria-label="DM notes (never sent)" rows={8} {...notes} /></label>
    </div>
  )
}
