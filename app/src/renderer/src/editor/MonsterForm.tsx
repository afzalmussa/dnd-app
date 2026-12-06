// The form for a homebrew or corrected monster. Anything without an input here is kept as it is,
// and can be changed with Edit as JSON.

import { useState } from 'react'
import { ABILITIES, SECTIONS, legendaryUses, setScore, withLegendaryUses } from '../../../shared/rules/monsterForm'

type Entry = Record<string, any>

const SIZES = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan']

// Passes the number on only when the box is left, so a half-typed or emptied box changes nothing:
// an empty legendary box removes its line, and a half-typed score would drag the save with it.
// Text that is no number also reads as empty, so it is thrown away and the old number shown again.
function LeaveNumber({ value, onLeave, label, disabled }: { value: number | null; onLeave: (v: number | null) => void; label: string; disabled?: boolean }) {
  const [refused, setRefused] = useState(0) // a new key puts the box back
  return <input key={`${refused}:${value ?? ''}`} type="number" className="num-input" aria-label={label} disabled={disabled} defaultValue={value ?? ''}
    onBlur={(e) => {
      if (e.target.validity.badInput) return setRefused(refused + 1)
      const v = e.target.value === '' ? null : Number(e.target.value)
      if (v !== value) onLeave(v)
    }} />
}

export function MonsterForm({ m, onChange }: { m: Entry; onChange: (m: Entry) => void }) {
  function set(change: (draft: Entry) => void) {
    const draft = JSON.parse(JSON.stringify(m))
    change(draft)
    onChange(draft)
  }
  // nullable: an emptied box is stored as null, as the book import does.
  const text = (label: string, key: string, nullable = false, wide = false) => (
    <label className={wide ? 'wide' : ''}>{label}<input type="text" className="text-input" value={m[key] ?? ''} onChange={(e) => set((d) => { d[key] = nullable ? e.target.value || null : e.target.value })} /></label>
  )
  const number = (label: string, value: number | null | undefined, change: (d: Entry, v: number | null) => void) => (
    <label>{label}<LeaveNumber label={label} value={value ?? null} onLeave={(v) => set((d) => change(d, v))} /></label>
  )
  const hp = (d: Entry, change: Entry) => {
    const next = { average: null, dice: '', ...d.hp, ...change }
    d.hp = next.average === null && !next.dice ? null : next
  }
  const legendary = legendaryUses(m)
  return (
    <div className="monster-form">
      <div className="edit-grid">
        {text('Name', 'name')}
        <label>Ruleset (2014 shows a legacy tag)
          <select value={m.source?.ruleset ?? '2024'} onChange={(e) => set((d) => { d.source = { ...d.source, ruleset: e.target.value } })}><option>2024</option><option>2014</option></select>
        </label>
        <label>Size<input type="text" className="text-input" list="monster-sizes" value={m.size ?? ''} onChange={(e) => set((d) => { d.size = e.target.value })} /></label>
        <datalist id="monster-sizes">{SIZES.map((s) => <option key={s} value={s} />)}</datalist>
        {text('Type', 'creatureType')}
        {text('Alignment', 'alignment')}
        {number('AC', m.ac, (d, v) => { d.ac = v })}
        {text('AC note', 'acNote', true)}
        {number('HP average', m.hp?.average, (d, v) => hp(d, { average: v }))}
        <label>HP dice<input type="text" className="text-input" placeholder="4d8 + 4" value={m.hp?.dice ?? ''} onChange={(e) => set((d) => hp(d, { dice: e.target.value }))} /></label>
        {text('Speed', 'speed')}
        {number('Initiative bonus', m.initiative?.bonus, (d, v) => { d.initiative = v === null ? null : { bonus: v, score: 10 + v } })}
      </div>
      <div className="edit-grid">
        {ABILITIES.map((a) => {
          const A = a.toUpperCase()
          const x = m.abilities?.[a] ?? { score: 10, mod: 0, save: 0 }
          return (
            <fieldset key={a}>
              <legend>{A} ({x.mod >= 0 ? '+' : ''}{x.mod})</legend>
              <label>Score<LeaveNumber label={`${A} score`} value={x.score ?? null} onLeave={(v) => { if (v !== null) onChange(setScore(m, a, v)) }} /></label>
              <label>Save<LeaveNumber label={`${A} save`} value={x.save ?? null} onLeave={(v) => set((d) => { d.abilities = { ...d.abilities, [a]: { ...x, save: v ?? x.mod } } })} /></label>
            </fieldset>
          )
        })}
      </div>
      <div className="edit-grid">
        {text('Skills', 'skills', true, true)}
        {text('Resistances', 'resistances', true, true)}
        {text('Vulnerabilities', 'vulnerabilities', true, true)}
        {text('Immunities', 'immunities', true, true)}
        {text('Senses', 'senses', false, true)}
        {text('Languages', 'languages', false, true)}
        {text('CR', 'cr', true)}
        {number('XP', m.xp, (d, v) => { d.xp = v })}
        {number('Proficiency bonus', m.pb, (d, v) => { d.pb = v })}
        <label>Legendary uses<LeaveNumber label="Legendary uses" value={legendary?.uses ?? null} onLeave={(v) => onChange(withLegendaryUses(m, v && v > 0 ? v : null, legendary?.lair ?? null))} /></label>
        <label>Legendary uses in lair<LeaveNumber label="Legendary uses in lair" disabled={!legendary} value={legendary?.lair ?? null} onLeave={(v) => onChange(withLegendaryUses(m, legendary!.uses, v && v > 0 ? v : null))} /></label>
      </div>
      <p className="muted small">For tracking in a fight, write a recharge or per-day count in the name: Bite (Recharge 5–6), Ward (2/Day).</p>
      {Object.entries(SECTIONS).map(([key, title]) => {
        const list: Entry[] = m.sections?.[key] ?? []
        const change = (apply: (list: Entry[]) => void) => set((d) => { const next = d.sections?.[key] ?? []; apply(next); d.sections = { ...d.sections, [key]: next } })
        return (
          <section key={key} aria-label={title}>
            <h3>{title}</h3>
            {list.map((e, i) => (
              <div key={i} className="edit-grid monster-entry">
                <input type="text" className="text-input" aria-label={`${title} name ${i + 1}`} placeholder="Name" value={e.name ?? ''} onChange={(ev) => change((l) => { l[i].name = ev.target.value })} />
                <textarea rows={2} aria-label={`${title} text ${i + 1}`} placeholder="Text" value={e.text ?? ''} onChange={(ev) => change((l) => { l[i].text = ev.target.value })} />
                <button className="small danger" aria-label={`Remove ${title} entry ${i + 1}`} onClick={() => change((l) => { l.splice(i, 1) })}>×</button>
              </div>
            ))}
            <button className="small" onClick={() => change((l) => { l.push({ name: '', text: '' }) })}>Add to {title.toLowerCase()}</button>
          </section>
        )
      })}
    </div>
  )
}
