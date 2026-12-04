// Spells tab: spellcasting ability, save DC, attack bonus, slots and the spell list.
// Type a spell name and pick it from the list: the school, casting time, range, components,
// duration and description are copied from the imported book data (if the data pack exists).

import { useMemo, useState } from 'react'
import { newId } from '../../../shared/character'
import type { SpellInfo } from '../../../shared/api'
import { ABILITIES } from '../../../shared/coreRules'
import { formatBonus } from '../../../shared/rules/abilities'
import { castSpell, ORDINALS, slotOptions, slotsLeft } from '../../../shared/rules/casting'
import { detailsFromSpell, spellKey } from '../../../shared/rules/spellData'
import { spellAttackBonus, spellSaveDC } from '../../../shared/rules/spellcasting'
import { characterClasses, findSubclass, maxSpellLevel, needsLand, preparedCounts, setLand } from '../../../shared/rules/spellPrep'
import type { Ability, CharacterFile, Land, PlayState, SpellDetails, SpellEntry } from '../../../shared/schema/character'
import { NumberInput, Section, TextInput, UsesTracker } from '../common/Inputs'
import { useRulesData } from '../rulesData'
import { useSheet } from '../SheetContext'

const LEVEL_NAMES = ['Cantrips', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th']

function firstSentence(text: string, max = 150): string {
  const m = text.match(/^(.+?[.!?])(\s|$)/)
  const sentence = m ? m[1] : text
  return sentence.length > max ? `${sentence.slice(0, max - 1)}…` : sentence
}

// The popup that appears when you hover a spell name.
function SpellPopup({ spell, details }: { spell: SpellEntry; details: SpellDetails }) {
  return (
    <div className="spell-popup" role="tooltip">
      <strong>{spell.name}</strong>
      <div className="muted small">
        {spell.level === 0 ? `${details.school} cantrip` : `Level ${spell.level} ${details.school}`}
        {details.concentration ? ' · Concentration' : ''}{details.ritual ? ' · Ritual' : ''}
      </div>
      <div className="spell-facts">
        <span><b>Casting time</b> {details.castingTime}</span>
        <span><b>Range</b> {details.range}</span>
        <span><b>Components</b> {details.components}</span>
        <span><b>Duration</b> {details.duration}</span>
      </div>
      <p>{details.description}</p>
      {details.higherLevels && <p><b>At higher levels.</b> {details.higherLevels}</p>}
      <div className="muted small">{details.classes.join(', ')} · {details.source}</div>
    </div>
  )
}

function SpellDetailsView({ details: d }: { details: SpellDetails | undefined }) {
  if (!d) return null
  return (
    <div className="spell-details">
      <div className="spell-facts">
        <span><b>School</b> {d.school}</span>
        <span><b>Casting time</b> {d.castingTime}{d.ritual ? ' (ritual)' : ''}</span>
        <span><b>Range</b> {d.range}</span>
        <span><b>Components</b> {d.components}</span>
        <span><b>Duration</b> {d.duration}</span>
      </div>
      <p>{d.description}</p>
      {d.higherLevels && <p><b>Higher levels.</b> {d.higherLevels}</p>}
      <p className="muted">{d.classes.join(', ')} · {d.source}</p>
    </div>
  )
}

export function SpellsTab() {
  const { character, update, editing } = useSheet()
  const casting = character.spellcasting
  const dc = spellSaveDC(character)
  const attack = spellAttackBonus(character)
  const hasSlots = casting.slotsMax.some((n) => n > 0)
  const { data } = useRulesData()
  const known = useMemo(() => data?.spells ?? [], [data])
  const counts = preparedCounts(character, data?.classes ?? [])
  const landDruids = characterClasses(character, data?.classes ?? []).flatMap(({ entry, cls }) => {
    const sub = findSubclass(data!.subclasses, cls.id, entry.subclass)
    return sub && needsLand(sub) ? [{ entry, sub, index: character.manualValues.classes.indexOf(entry) }] : []
  })
  const [open, setOpen] = useState<string | null>(null)
  const [quickAdd, setQuickAdd] = useState('')
  const [choosing, setChoosing] = useState<string | null>(null) // spell whose Cast chooser is open
  const [cast, setCast] = useState<{ message: string; after: string; undo: Pick<PlayState, 'spellSlotsUsed' | 'concentration'> } | null>(null)

  const castState = (c: CharacterFile) => JSON.stringify([c.id, c.state.spellSlotsUsed, c.state.concentration ?? null])

  function doCast(id: string, how: number | 'ritual' | 'cantrip', details: SpellDetails | undefined) {
    // Spells saved without book details get them now, so concentration and ritual are known.
    const run = (c: CharacterFile) => {
      const entry = c.spells.find((s) => s.id === id)
      if (entry && !entry.details && details) entry.details = details
      return castSpell(c, id, how)
    }
    const draft = structuredClone(character)
    const result = run(draft)
    if (!result.ok) return alert(result.reason)
    const old = character.state.concentration
    if (details?.concentration && old && !confirm(`You are concentrating on ${old.name}. Casting this spell ends that concentration. Cast it?`)) return
    update((c) => { run(c) })
    setCast({ message: result.message, after: castState(draft), undo: { spellSlotsUsed: character.state.spellSlotsUsed, concentration: old ?? null } })
    setChoosing(null)
  }

  const byKey = useMemo(() => new Map(known.map((s) => [spellKey(s.name), s])), [known])
  // Spells on the character's own class list come first in the suggestions.
  const classNames = character.manualValues.classes.map((c) => c.name.toLowerCase())
  const suggestions = useMemo(
    () => [...known].sort((a, b) => Number(b.classLists.some((c) => classNames.includes(c.toLowerCase()))) - Number(a.classLists.some((c) => classNames.includes(c.toLowerCase()))) || a.name.localeCompare(b.name)),
    [known, classNames.join(',')]
  )

  // Fills a spell entry from the book data when the typed name matches one.
  function applyName(entry: SpellEntry, name: string) {
    entry.name = name
    const match = byKey.get(spellKey(name))
    if (match) {
      entry.spellId = match.id
      entry.level = match.level ?? entry.level
      entry.details = detailsFromSpell(match)
      entry.notes = entry.notes || (match.concentration ? 'Concentration' : '')
    }
  }

  function addByName(name: string) {
    if (!name.trim()) return
    update((c) => {
      const entry: SpellEntry = { id: newId(), spellId: null, name: name.trim(), level: 1, prepared: false, notes: '' }
      applyName(entry, name.trim())
      entry.prepared = entry.level === 0
      c.spells.push(entry)
    })
    setQuickAdd('')
  }

  return (
    <div className="tab-body">
      <Section title="Spellcasting">
        <div className="spell-header">
          <label>
            Ability
            <select
              value={casting.ability ?? ''}
              onChange={(e) => update((c) => { c.spellcasting.ability = (e.target.value || null) as Ability | null })}
            >
              <option value="">None</option>
              {ABILITIES.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          <div className="stat">
            <span className="small-label">Save DC</span>
            <span className="stat-value">{dc ?? '–'}</span>
          </div>
          <div className="stat">
            <span className="small-label">Spell attack</span>
            <span className="stat-value">{attack === null ? '–' : formatBonus(attack)}</span>
          </div>
          {landDruids.map(({ entry, sub, index }) => (
            <label key={index}>
              Land (choose after a Long Rest)
              <select value={entry.land ?? ''} onChange={(e) => update((c) => { setLand(c, index, e.target.value as Land, sub, known, data!) })}>
                <option value="" disabled>Choose…</option>
                <option value="arid">Arid</option>
                <option value="polar">Polar</option>
                <option value="temperate">Temperate</option>
                <option value="tropical">Tropical</option>
              </select>
            </label>
          ))}
        </div>
      </Section>

      <Section title="Spell Slots">
        {!hasSlots && !editing && <p className="muted">No spell slots. Use Edit sheet to set them.</p>}
        <div className="slots">
          {casting.slotsMax.map((max, i) =>
            editing ? (
              <label key={i} className="slot-edit">
                {LEVEL_NAMES[i + 1]}
                <NumberInput value={max} min={0} onChange={(v) => update((c) => { c.spellcasting.slotsMax[i] = Math.max(0, v ?? 0) })} />
              </label>
            ) : max > 0 ? (
              <div className="slot-row" key={i}>
                <span className="slot-level">{LEVEL_NAMES[i + 1]}</span>
                <UsesTracker
                  max={max}
                  used={Math.min(character.state.spellSlotsUsed[i] ?? 0, max)}
                  onChange={(used) => update((c) => { c.state.spellSlotsUsed[i] = used })}
                />
              </div>
            ) : null
          )}
        </div>
      </Section>

      <Section
        title={`Spells (prepared ${counts.prepared}${counts.preparedMax ? ` / ${counts.preparedMax}` : ''} · cantrips ${counts.cantrips}${counts.cantripMax ? ` / ${counts.cantripMax}` : ''})`}
        actions={
          <span className="quick-add">
            <input
              type="text"
              className="text-input"
              list="known-spells"
              value={quickAdd}
              placeholder={known.length ? 'Add a spell: start typing…' : 'Add a spell by name'}
              onChange={(e) => setQuickAdd(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') addByName(quickAdd) }}
            />
            <button className="small" onClick={() => addByName(quickAdd)}>Add</button>
          </span>
        }
      >
        <datalist id="known-spells">
          {suggestions.map((s) => <option key={s.id} value={s.name}>{`${s.level === 0 ? 'Cantrip' : `Level ${s.level}`} ${s.school ?? ''}`}</option>)}
        </datalist>
        {known.length === 0 && <p className="muted">The book data was not found, so names are not suggested. Run the book import to enable it.</p>}
        {character.spells.length === 0 && <p className="muted">No spells yet.</p>}
        {counts.preparedMax > 0 && counts.prepared > counts.preparedMax && <p className="warning small">{counts.prepared - counts.preparedMax} more spells prepared than your class table allows. Tick "Always" (Edit sheet) on spells a species or feat gives you.</p>}
        {counts.cantripMax > 0 && counts.cantrips > counts.cantripMax && <p className="warning small">{counts.cantrips - counts.cantripMax} more cantrips than your class table allows. Tick "Always" (Edit sheet) on cantrips from a species or feat.</p>}
        {/* Undo is only offered while nothing else has changed slots or concentration, so it cannot overwrite later changes. */}
        {cast && cast.after === castState(character) && (
          <div className="message" role="status">
            {cast.message}
            <button className="small" onClick={() => { update((c) => { Object.assign(c.state, cast.undo) }); setCast(null) }}>Undo</button>
          </div>
        )}
        <div className="spell-table">
        {!editing && character.spells.length > 0 && (
          <div className="spell-row-wide spell-head small-label">
            <span title="Prepared">✓</span><span>Spell</span><span>Casting time</span><span>Range</span><span>Components</span><span>Duration</span><span className="spell-what">What it does</span><span>Notes</span>
          </div>
        )}
        {LEVEL_NAMES.map((levelName, level) => {
          const spells = character.spells.filter((s) => s.level === level)
          if (spells.length === 0) return null
          return (
            <div className="spell-group" key={level}>
              <div className="small-label">{levelName}</div>
              {spells.map((spell) => {
                const index = character.spells.findIndex((s) => s.id === spell.id)
                return editing ? (
                  <div className="spell-row" key={spell.id}>
                    <input
                      type="text"
                      className="text-input"
                      list="known-spells"
                      value={spell.name}
                      onChange={(e) => update((c) => applyName(c.spells[index], e.target.value))}
                    />
                    <select value={spell.level} onChange={(e) => update((c) => { c.spells[index].level = Number(e.target.value) })}>
                      {LEVEL_NAMES.map((n, l) => <option key={l} value={l}>{n}</option>)}
                    </select>
                    <label className="checkbox small" title="Always prepared: does not count against the limit">
                      <input type="checkbox" checked={!!spell.alwaysPrepared}
                        onChange={(e) => update((c) => { c.spells[index].alwaysPrepared = e.target.checked; delete c.spells[index].markedBy; if (e.target.checked) c.spells[index].prepared = true })} />
                      Always
                    </label>
                    <TextInput value={spell.notes} placeholder="Notes" onChange={(v) => update((c) => { c.spells[index].notes = v })} />
                    <button className="small danger" onClick={() => update((c) => { c.spells.splice(index, 1) })}>Remove</button>
                  </div>
                ) : (
                  <div className="spell-block" key={spell.id}>
                    {(() => {
                      const details = spell.details ?? (byKey.get(spellKey(spell.name)) ? detailsFromSpell(byKey.get(spellKey(spell.name))!) : undefined)
                      return (
                        <>
                          <div className="spell-row spell-row-wide">
                            {level > 0 ? (
                              <input type="checkbox" title={spell.alwaysPrepared ? 'Always prepared' : 'Prepared'} checked={spell.prepared} disabled={spell.alwaysPrepared}
                                onChange={(e) => update((c) => { c.spells[index].prepared = e.target.checked })} />
                            ) : <span className="spell-checkbox-gap" />}
                            <span>
                              <span className="spell-name-wrap">
                                <button className="link" onClick={() => setOpen(open === spell.id ? null : spell.id)}>{spell.name}</button>
                                {details && <SpellPopup spell={spell} details={details} />}
                              </span>
                              {(level === 0 || spell.prepared) && (
                                <button className="small spell-cast" aria-label={`Cast ${spell.name}`} aria-expanded={choosing === spell.id} onClick={() => setChoosing(choosing === spell.id ? null : spell.id)}>Cast</button>
                              )}
                            </span>
                            {details ? (
                              <>
                                <span className="spell-cell" title="Casting time">{details.castingTime}{details.ritual ? ' (ritual)' : ''}</span>
                                <span className="spell-cell" title="Range">{details.range}</span>
                                <span className="spell-cell" title="Components">{details.components}</span>
                                <span className="spell-cell" title="Duration">{details.duration}</span>
                                <span className="muted spell-what" title="What it does">{firstSentence(details.description)}</span>
                              </>
                            ) : <span className="muted spell-missing">No book details found for this spell name.</span>}
                            {(spell.alwaysPrepared || spell.notes) && (
                              <span className="spell-tags">
                                {spell.alwaysPrepared && <span className="chip">Always prepared</span>}
                                {spell.notes && !spell.notes.startsWith('Always prepared (') && <span className="muted">{spell.notes}</span>}
                              </span>
                            )}
                          </div>
                          {choosing === spell.id && (level === 0 || spell.prepared) && (
                            <CastChooser spell={spell} details={details} onCast={(how) => doCast(spell.id, how, details)} onCancel={() => setChoosing(null)} />
                          )}
                          {open === spell.id && <SpellDetailsView details={details} />}
                        </>
                      )
                    })()}
                  </div>
                )
              })}
            </div>
          )
        })}
        </div>
      </Section>

      {data && characterClasses(character, data.classes).filter((k) => k.cls.spellcasting).map((k) => (
        <ClassSpellList key={k.cls.id} className={k.cls.name} maxLevel={maxSpellLevel(k.cls, k.entry.level)} spells={known} counts={counts} />
      ))}
    </div>
  )
}

function CastChooser(props: { spell: SpellEntry; details: SpellDetails | undefined; onCast: (how: number | 'ritual' | 'cantrip') => void; onCancel: () => void }) {
  const { character } = useSheet()
  const { spell, details } = props
  const slots = spell.level === 0 ? [] : slotOptions(character, spell.level)
  return (
    <div className="cast-chooser" role="group" aria-label={`Cast ${spell.name}`}>
      {spell.level === 0 && <button className="small" onClick={() => props.onCast('cantrip')}>Cast cantrip</button>}
      {slots.map((level) => (
        <button className="small" key={level} onClick={() => props.onCast(level)}>{ORDINALS[level]} level slot ({slotsLeft(character, level)} left)</button>
      ))}
      {spell.level > 0 && slots.length === 0 && <span className="warning small">No unused slot of {ORDINALS[spell.level]} level or higher.</span>}
      {spell.level > 0 && details?.ritual && <button className="small" onClick={() => props.onCast('ritual')}>Cast as ritual</button>}
      <button className="small" onClick={props.onCancel}>Cancel</button>
      {details?.higherLevels && <p className="small"><b>Higher levels.</b> {details.higherLevels}</p>}
    </div>
  )
}

// The whole class list up to the highest level you can prepare. Ticking prepares the spell.
function ClassSpellList(props: { className: string; maxLevel: number; spells: SpellInfo[]; counts: ReturnType<typeof preparedCounts> }) {
  const { character, update } = useSheet()
  const [filter, setFilter] = useState('')
  const { counts } = props
  const mine = new Map(character.spells.map((s) => [spellKey(s.name), s]))
  const list = props.spells
    .filter((s) => (s.level ?? 0) <= props.maxLevel && s.classLists.some((c) => c.toLowerCase() === props.className.toLowerCase()) && s.name.toLowerCase().includes(filter.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name))

  function toggle(info: SpellInfo, on: boolean) {
    update((c) => {
      const index = c.spells.findIndex((s) => spellKey(s.name) === spellKey(info.name))
      if (index < 0) {
        if (on) c.spells.push({ id: newId(), spellId: info.id, name: info.name, level: info.level ?? 1, prepared: true, notes: '', details: detailsFromSpell(info) })
      } else if (on) c.spells[index].prepared = true
      // A wizard keeps the spell in the book, and a spell with your notes on it is kept too.
      else if (info.level !== 0 && (props.className === 'Wizard' || c.spells[index].notes)) c.spells[index].prepared = false
      else c.spells.splice(index, 1)
    })
  }

  return (
    <Section
      title={`Prepare from the ${props.className} list (prepared ${counts.prepared} / ${counts.preparedMax} · cantrips ${counts.cantrips} / ${counts.cantripMax})`}
      actions={<input type="text" className="text-input" placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} />}
    >
      <div className="class-list">
      {LEVEL_NAMES.slice(0, props.maxLevel + 1).map((levelName, level) => {
        const spells = list.filter((s) => (s.level ?? 0) === level)
        if (!spells.length) return null
        return (
          <details key={level} open={!!filter || undefined}>
            <summary>{levelName} ({spells.length})</summary>
            <div className="class-spells">
              {spells.map((s) => {
                const entry = mine.get(spellKey(s.name))
                const checked = !!entry && (level === 0 || entry.prepared)
                const full = level === 0 ? counts.cantripMax > 0 && counts.cantrips >= counts.cantripMax : counts.preparedMax > 0 && counts.prepared >= counts.preparedMax
                return (
                  <label key={s.id} className="checkbox" title={s.text}>
                    <input type="checkbox" checked={checked} disabled={entry?.alwaysPrepared || (!checked && full)} onChange={(e) => toggle(s, e.target.checked)} />
                    {s.name}{s.ruleset === '2014' ? ' (legacy)' : ''}{entry?.alwaysPrepared ? ' (always)' : ''}
                  </label>
                )
              })}
            </div>
          </details>
        )
      })}
      </div>
    </Section>
  )
}
