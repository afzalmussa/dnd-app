// Companions tab: creatures that fight beside the character, and a Druid's Wild Shape forms.
// Beast stat blocks are copied onto the character; spirits from spells are typed by hand.
// The app applies none of the Wild Shape rules differences: it shows the rules text.

import { useEffect, useState } from 'react'
import { newId } from '../../../shared/character'
import { CONDITIONS } from '../../../shared/coreRules'
import { changeCompanionHp, companionFrom, useWildShape, wildShapeEffects } from '../../../shared/rules/companions'
import { resourceMax } from '../../../shared/rules/effects'
import type { MonsterStats } from '../../../shared/rules/encounter'
import { NumberInput, Section, TagList, TextInput } from '../common/Inputs'
import { StatBlock } from '../common/StatBlock'
import { useConditionText } from '../rulesData'
import { useSheet } from '../SheetContext'

export function CompanionsTab(props: { onUseForm: (form: MonsterStats) => void }) {
  const { character } = useSheet()
  const [beasts, setBeasts] = useState<MonsterStats[] | null>(null)
  useEffect(() => {
    window.api.listBeasts().then(setBeasts).catch(() => setBeasts([]))
  }, [])
  const druid = character.manualValues.classes.some((c) => c.level > 0 && c.name.trim().toLowerCase() === 'druid')

  return (
    <div className="tab-body">
      {beasts?.length === 0 && <p className="warning small">No beast stat blocks in the book data. Companions can still be typed by hand.</p>}
      <Companions beasts={beasts ?? []} />
      {druid && <WildShape beasts={beasts ?? []} onUseForm={props.onUseForm} />}
    </div>
  )
}

// A search box over the beasts; every word typed must be in the name or "cr N".
function BeastSearch(props: { label: string; beasts: MonsterStats[]; onPick: (b: MonsterStats) => void }) {
  const [query, setQuery] = useState('')
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const matches = words.length === 0 ? [] : props.beasts
    .filter((b) => words.every((w) => `${b.name} cr ${b.cr}`.toLowerCase().includes(w)))
    .sort((a, b) => Number(b.name.toLowerCase().startsWith(words[0])) - Number(a.name.toLowerCase().startsWith(words[0])) || a.name.localeCompare(b.name))
  return (
    <div>
      <input type="search" className="text-input" aria-label={props.label} placeholder={`${props.label}…`} value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="beast-matches">
        {matches.map((b) => (
          <button key={b.id} className="link-row" onClick={() => { props.onPick(b); setQuery('') }}>
            {b.name} <span className="muted small">CR {b.cr} · AC {b.ac} · HP {b.hp?.average} · {b.speed}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function Companions(props: { beasts: MonsterStats[] }) {
  const { character, update } = useSheet()
  const conditionText = useConditionText()
  const [name, setName] = useState('')
  const [hp, setHp] = useState<number | null>(null)
  const [amounts, setAmounts] = useState<Record<string, number | null>>({})
  const list = character.companions ?? []

  function addByHand() {
    const max = Math.max(0, hp ?? 0)
    update((c) => { (c.companions ??= []).push({ id: newId(), name: name.trim(), block: null, hpMax: max, hpCurrent: max, conditions: [], notes: '' }) })
    setName('')
    setHp(null)
  }

  function changeHp(i: number, id: string, sign: 1 | -1) {
    const amount = Math.max(0, amounts[id] ?? 0)
    update((c) => changeCompanionHp(c.companions![i], sign * amount))
    setAmounts({ ...amounts, [id]: null })
  }

  return (
    <Section title="Companions">
      <BeastSearch label="Add a beast" beasts={props.beasts} onPick={(b) => update((c) => { (c.companions ??= []).push(companionFrom(b)) })} />
      <div className="play-controls">
        <span className="small-label">Or by hand</span>
        <TextInput value={name} placeholder="Name" onChange={setName} />
        <NumberInput value={hp} min={0} placeholder="Max HP" onChange={setHp} />
        <button className="small" disabled={!name.trim()} onClick={addByHand}>Add by hand</button>
      </div>
      {list.length === 0 && <p className="muted">No companions yet.</p>}
      {list.map((x, i) => (
        <div className="feature companion" key={x.id}>
          <div className="feature-head">
            <TextInput value={x.name} onChange={(v) => update((c) => { c.companions![i].name = v })} />
            <button className="small danger" onClick={() => { if (confirm(`Remove ${x.name || 'this companion'}?`)) update((c) => { c.companions!.splice(i, 1) }) }}>Remove</button>
          </div>
          <div className="feature-meta">
            <span className="companion-hp">HP <strong>{x.hpCurrent}</strong> /</span>
            <NumberInput value={x.hpMax} min={0} title="Maximum HP" onChange={(v) => { if (v !== null) update((c) => { c.companions![i].hpMax = Math.max(0, v) }) }} />
            <NumberInput value={amounts[x.id] ?? null} min={0} placeholder="amount" onChange={(v) => setAmounts({ ...amounts, [x.id]: v })} />
            <button className="small danger" onClick={() => changeHp(i, x.id, -1)}>Damage</button>
            <button className="small good" onClick={() => changeHp(i, x.id, 1)}>Heal</button>
          </div>
          <TagList items={x.conditions} editable options={CONDITIONS} describe={conditionText} placeholder="Add condition…" onChange={(v) => update((c) => { c.companions![i].conditions = v })} />
          <label>Notes <textarea value={x.notes} rows={2} onChange={(ev) => update((c) => { c.companions![i].notes = ev.target.value })} /></label>
          {x.block && <details><summary className="small">Stat block</summary><StatBlock block={x.block} /></details>}
        </div>
      ))}
    </Section>
  )
}

function WildShape(props: { beasts: MonsterStats[]; onUseForm: (form: MonsterStats) => void }) {
  const { character, update } = useSheet()
  const [refused, setRefused] = useState('')
  useEffect(() => setRefused(''), [character])
  const forms = character.knownForms ?? []
  const effects = wildShapeEffects(character)
  const counted = effects.filter((e) => e.uses)
  const total = counted.reduce((n, e) => n + resourceMax(character, e), 0)
  const left = counted.reduce((n, e) => n + Math.max(0, resourceMax(character, e) - e.uses!.used), 0)

  function use(form: MonsterStats) {
    if (!useWildShape(structuredClone(character))) {
      setRefused(counted.length ? 'No Wild Shape uses left.' : 'There is no Wild Shape use counter. On the Features and Traits tab, use Edit sheet and tick Limited uses on Wild Shape.')
      return
    }
    update((c) => { useWildShape(c) })
    props.onUseForm(form)
  }

  return (
    <Section title={counted.length ? `Wild Shape (${left} / ${total} uses left)` : 'Wild Shape'}>
      <BeastSearch label="Add a known form" beasts={props.beasts}
        onPick={(b) => update((c) => { if (!c.knownForms?.some((f) => f.id === b.id)) (c.knownForms ??= []).push(structuredClone(b)) })} />
      {forms.length === 0 && <p className="muted">No known forms yet.</p>}
      {forms.map((f, i) => (
        <div className="feature" key={f.id}>
          <div className="feature-head">
            <span><strong>{f.name}</strong> <span className="muted small">CR {f.cr} · {f.speed}</span></span>
            <span>
              <button className="small primary" onClick={() => use(f)}>Use form</button>{' '}
              <button className="small danger" onClick={() => update((c) => { c.knownForms!.splice(i, 1) })}>Forget</button>
            </span>
          </div>
          <details><summary className="small">Stat block</summary><StatBlock block={f} /></details>
        </div>
      ))}
      {refused && <div className="warning" role="alert">{refused}</div>}
      {effects.map((e) => <details key={e.id}><summary className="small">Wild Shape rules</summary><p className="description">{e.description}</p></details>)}
    </Section>
  )
}
