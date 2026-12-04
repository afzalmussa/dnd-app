// Character creator: builds a level 1 character step by step from the imported book data.
// The rules are in shared/rules/creator/; this file shows the steps and keeps the choices.

import { useEffect, useMemo, useState } from 'react'
import { ABILITIES } from '../../../shared/coreRules'
import type { BackgroundInfo, ItemInfo } from '../../../shared/api'
import { POINT_BUDGET, pointsSpent, STANDARD_ARRAY, type ScoreMethod } from '../../../shared/rules/creator/abilityScores'
import {
  createCharacter, creationProblems, creatorRequirements, emptyChoices, picksFor, pruneChoices, setEquipment, setPicks,
  type CreatorChoices, type CreatorData, type CreatorRequirement
} from '../../../shared/rules/creator/build'
import { parseEquipment } from '../../../shared/rules/creator/equipment'
import type { Ability, CharacterFile } from '../../../shared/schema/character'
import { NumberInput } from '../common/Inputs'
import { PickList } from '../common/PickList'
import { PLAYER_EDITION } from '../edition'
import { useRulesData } from '../rulesData'

const STEPS = ['Class and level', 'Background', 'Species', 'Ability scores', 'Class choices', 'Spells', 'Equipment', 'Review']
const [CLASS, BACKGROUND, SPECIES, SCORES, CHOICES, SPELLS, EQUIPMENT, REVIEW] = STEPS.map((_, i) => i)
const IMPORT_COMMAND = '.venv\\Scripts\\python tools\\book_import\\import_books.py --book phb24'

function useCreatorData(): { data: CreatorData | null; error: string } {
  const rules = useRulesData()
  const [extra, setExtra] = useState<{ backgrounds: BackgroundInfo[]; items: ItemInfo[] } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    Promise.all([window.api.listBackgrounds(), window.api.listItems()])
      .then(([backgrounds, items]) => setExtra({ backgrounds, items }))
      .catch(() => setError('Could not read the book data.'))
  }, [])
  const data = useMemo(() => (rules.data && extra ? { ...rules.data, species: rules.data.species ?? [], ...extra } : null), [rules.data, extra])
  return { data, error: rules.error || error }
}

// The step that shows a requirement.
function stepOf(r: CreatorRequirement): number {
  if (r.id.endsWith('.equipmentTool')) return EQUIPMENT
  if (r.step === 'spells') return SPELLS
  if (r.step === 'species' || r.id.startsWith('feat.species.')) return SPECIES
  if (r.id.startsWith('background.') || r.id.startsWith('feat.background.')) return BACKGROUND
  return CHOICES
}

// The step where each problem from creationProblems can be fixed, in the same order.
function problemSteps(problems: string[], reqs: CreatorRequirement[], choices: CreatorChoices): number[] {
  // Two requirements can share a prompt (Skilled from the background and again from Versatile). creationProblems lists
  // unmet requirements in the order of reqs, so each message goes to the next unmet requirement that gives it.
  const message = (r: CreatorRequirement) => `${r.prompt} (${new Set(picksFor(choices, r.id)).size}/${r.count})`
  const unmet = reqs.filter((r) => r.count && new Set(picksFor(choices, r.id)).size !== r.count)
  return problems.map((p) => {
    const i = unmet.findIndex((r) => message(r) === p)
    return i >= 0 ? stepOf(unmet.splice(i, 1)[0]) : problemStep(p, reqs, choices)
  })
}

// The step for a problem that is not an unmet requirement.
function problemStep(problem: string, reqs: CreatorRequirement[], choices: CreatorChoices): number {
  // A doubled skill, tool or language: the last step where it was picked.
  const twice = problem.match(/^(.+) is already granted by /)?.[1]
  if (twice) {
    const steps = reqs.filter((r) => r.options.some((o) => o.label === twice && picksFor(choices, r.id).includes(o.id))).map(stepOf)
    return steps.length ? Math.max(...steps) : CHOICES
  }
  if (/equipment\.$/.test(problem)) return EQUIPMENT
  if (/^(Give the character a name|The starting level|Choose a class|Class, species or background data)|has no level 1/.test(problem)) return CLASS
  if (/background|^Raise one ability/i.test(problem)) return BACKGROUND
  if (/species/i.test(problem)) return SPECIES
  return SCORES
}

const legacy = (x: { legacy: boolean }) => (x.legacy ? ' (legacy)' : '')
const signed = (n: number) => (n >= 0 ? `+${n}` : String(n))

export function CreatorWizard({ onCancel, onDone }: { onCancel: () => void; onDone: (character: CharacterFile, targetLevel: number) => void }) {
  const { data, error } = useCreatorData()
  const [step, setStep] = useState(CLASS)
  const [choices, setChoices] = useState(emptyChoices)
  const change = (next: CreatorChoices) => setChoices(data ? pruneChoices(next, data) : next)
  const set = (fields: Partial<CreatorChoices>) => change({ ...choices, ...fields })

  const missingData = !!data && (!data.species.length || !data.backgrounds.length || !data.classes.length)
  const reqs = useMemo(() => (data && !missingData ? creatorRequirements(choices, data) : []), [choices, data, missingData])
  const problems = useMemo(() => (data ? creationProblems(choices, data) : []), [choices, data])
  const steps = problemSteps(problems, reqs, choices)
  const stepProblems = problems.filter((_, i) => steps[i] === step)
  const result = useMemo(() => {
    if (!data || step !== REVIEW || problems.length) return null
    try {
      return createCharacter(choices, data)
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [choices, data, step, problems])

  const cls = data?.classes.find((c) => c.id === choices.classId)
  const background = data?.backgrounds.find((b) => b.id === choices.backgroundId)
  const species = data?.species.find((s) => s.id === choices.speciesId)

  function cancel() {
    if (JSON.stringify(choices) !== JSON.stringify(emptyChoices()) && !confirm('Close the creator? Nothing you chose is saved.')) return
    onCancel()
  }

  function renderRequirement(r: CreatorRequirement) {
    if (r.count === 0) {
      // A written note; its prompt points at the feature text, so show it here.
      const feature = cls?.features.find((f) => r.id.endsWith(`.choice.${f.id}`))
      return (
        <div className="requirement" key={r.id}>
          <h4>{r.prompt}</h4>
          {feature && <p className="feature-text">{feature.text}</p>}
          <textarea className="text-input" rows={2} value={choices.notes[r.id] ?? ''} onChange={(e) => set({ notes: { ...choices.notes, [r.id]: e.target.value } })} />
        </div>
      )
    }
    return (
      <div className="requirement" key={r.id}>
        <h4>{r.prompt}</h4>
        {r.options.length === 0
          ? <p className="muted">Nothing to pick yet: make the choices above first.</p>
          : <PickList count={r.count} value={picksFor(choices, r.id)} options={r.options} onChange={(v) => change(setPicks(choices, r.id, v))} />}
      </div>
    )
  }
  const requirementsOf = (s: number) => reqs.filter((r) => stepOf(r) === s).map(renderRequirement)

  function equipmentPicker(side: 'class' | 'background', title: string, text: string | undefined) {
    const options = parseEquipment(text ?? '', data!.items)
    if (!options.length) return null
    const list = (o: (typeof options)[number]) => [...o.items.map((i) => (i.quantity > 1 ? `${i.quantity} ${i.name}` : i.name)), ...(o.gp ? [`${o.gp} GP`] : [])].join(', ')
    return (
      <div className="requirement" key={side}>
        <h4>{title}</h4>
        <PickList count={1} value={choices.equipment[side] ? [choices.equipment[side]] : []}
          options={options.map((o) => ({ id: o.label, label: `${o.label}: ${list(o)}` }))} onChange={(v) => change(setEquipment(choices, side, v[0]))} />
      </div>
    )
  }

  function setMethod(method: ScoreMethod) {
    const start = method === 'pointBuy' ? 8 : 0
    set({ method, scores: { str: start, dex: start, con: start, int: start, wis: start, cha: start }, rolls: method === 'rolled' ? [0, 0, 0, 0, 0, 0] : [] })
  }
  function setScore(ability: Ability, value: number) {
    const scores = { ...choices.scores, [ability]: value }
    set({ scores, rolls: choices.method === 'rolled' ? ABILITIES.map((a) => scores[a.id as Ability]) : choices.rolls })
  }

  const allowed = background ? (background.abilityOptions.length ? background.abilityOptions : ABILITIES.map((a) => a.id as Ability)) : []

  return (
    <div className="modal-backdrop">
      <div className="modal levelup creator">
        <header>
          <h2>New character</h2>
          <ol className="steps">
            {STEPS.map((s, i) => <li key={s} className={i === step ? 'on' : i < step ? 'done' : ''}>{s}</li>)}
          </ol>
          <button className="small" onClick={cancel}>Cancel</button>
        </header>

        {error && <p className="error">{error}</p>}
        {!data && !error && <p className="muted">Loading the book data…</p>}
        {missingData && (PLAYER_EDITION ? (
          <p className="error">
            The Player's Handbook classes, species or backgrounds are missing from this app's book data. Ask your DM for an
            updated copy of the app, or close this and use a blank sheet.
          </p>
        ) : (
          <p className="error">
            The Player's Handbook classes, species or backgrounds are not in the book data. Import them in the app's source
            folder with <code>{IMPORT_COMMAND}</code> and build again, or close this and use a blank sheet.
          </p>
        ))}

        {data && !missingData && (
          <section>
            {step === CLASS && (
              <>
                <div className="creator-fields">
                  <label>Name <input type="text" className="text-input" value={choices.name} onChange={(e) => set({ name: e.target.value })} /></label>
                  <label>Player <input type="text" className="text-input" value={choices.player} onChange={(e) => set({ player: e.target.value })} /></label>
                  <label>Starting level <NumberInput value={choices.targetLevel || null} min={1} max={20} onChange={(v) => set({ targetLevel: v ?? 0 })} /></label>
                </div>
                <p className="muted">Above level 1, the level-up screens follow once the character is made.</p>
                <div className="class-grid">
                  {data.classes.filter((c) => c.ruleset !== '2014').map((c) => (
                    <button key={c.id} className={`class-card ${choices.classId === c.id ? 'on' : ''}`} onClick={() => set({ classId: c.id })}>
                      <strong>{c.name}</strong>
                      <span>d{c.hitDie} hit die</span>
                    </button>
                  ))}
                </div>
                {cls && (
                  <>
                    <h3>{cls.name} at level 1</h3>
                    {cls.features.filter((f) => f.level === 1).map((f) => (
                      <details key={f.id}><summary>{f.name}</summary><p className="feature-text">{f.text}</p></details>
                    ))}
                  </>
                )}
              </>
            )}

            {step === BACKGROUND && (
              <>
                <PickList count={1} value={choices.backgroundId ? [choices.backgroundId] : []} onChange={(v) => set({ backgroundId: v[0] })}
                  options={data.backgrounds.map((b) => ({ id: b.id, label: b.name + legacy(b), detail: `Skills: ${b.skillProficiencies.join(', ')}` }))} />
                {background && (
                  <>
                    <p>Skills: {background.skillProficiencies.join(', ')}. Tool: {background.toolProficiency ?? 'none'}. Origin feat: {data.feats.find((f) => f.id === background.originFeatId)?.name ?? 'your choice'}.</p>
                    <h4>Ability increases: +2 to one and +1 to another, or +1 to three</h4>
                    <div className="score-grid">
                      {allowed.map((a) => (
                        <div key={a} className="score-row"><label>{ABILITIES.find((x) => x.id === a)!.name}{' '}
                          <select aria-label={`${ABILITIES.find((x) => x.id === a)!.name} increase`} value={choices.increases[a] ?? 0}
                            onChange={(e) => set({ increases: { ...choices.increases, [a]: Number(e.target.value) } })}>
                            {[0, 1, 2].map((n) => <option key={n} value={n}>+{n}</option>)}
                          </select>
                        </label></div>
                      ))}
                    </div>
                  </>
                )}
                {requirementsOf(BACKGROUND)}
              </>
            )}

            {step === SPECIES && (
              <>
                <PickList count={1} value={choices.speciesId ? [choices.speciesId] : []} onChange={(v) => set({ speciesId: v[0] })}
                  options={data.species.map((s) => ({ id: s.id, label: s.name + legacy(s) }))} />
                {species && (
                  <>
                    <p>{species.creatureType}, speed {species.speedFeet} ft{species.darkvisionFeet ? `, Darkvision ${species.darkvisionFeet} ft` : ''}.</p>
                    {species.traits.filter((t) => t.level <= 1).map((t) => (
                      <details key={t.id}><summary>{t.name}</summary><p className="feature-text">{t.text}</p></details>
                    ))}
                  </>
                )}
                {requirementsOf(SPECIES)}
              </>
            )}

            {step === SCORES && (
              <>
                <div className="creator-fields">
                  {([['standard', 'Standard array'], ['pointBuy', 'Point buy'], ['rolled', 'Rolled at the table']] as const).map(([m, label]) => (
                    <label key={m}><input type="radio" checked={choices.method === m} onChange={() => setMethod(m)} /> {label}</label>
                  ))}
                </div>
                <p className="muted">
                  {choices.method === 'standard' && 'Give each of 15, 14, 13, 12, 10 and 8 to one ability.'}
                  {choices.method === 'pointBuy' && `Scores from 8 to 15. Points spent: ${pointsSpent(choices.scores)} of ${POINT_BUDGET}.`}
                  {choices.method === 'rolled' && 'Type the six totals you rolled at the table (3 to 18), one per ability.'}
                </p>
                <div className="score-grid">
                  {ABILITIES.map((a) => {
                    const id = a.id as Ability
                    const score = choices.scores[id]
                    const final = Math.min(20, score + (choices.increases[id] ?? 0))
                    return (
                      <div key={id} className="score-row">
                        {choices.method === 'standard' ? (
                          <label>{a.name}{' '}
                            <select aria-label={a.name} value={score} onChange={(e) => setScore(id, Number(e.target.value))}>
                              <option value={0}>–</option>
                              {STANDARD_ARRAY.map((n) => <option key={n} value={n}>{n}</option>)}
                            </select>
                          </label>
                        ) : (
                          <label>{a.name} <NumberInput value={score || null} min={choices.method === 'pointBuy' ? 8 : 3} max={choices.method === 'pointBuy' ? 15 : 18} onChange={(v) => setScore(id, v ?? 0)} /></label>
                        )}
                        <span className="muted">{score ? `with background ${final} (${signed(Math.floor((final - 10) / 2))})` : ''}</span>
                      </div>
                    )
                  })}
                </div>
              </>
            )}

            {step === CHOICES && (reqs.some((r) => stepOf(r) === CHOICES) ? requirementsOf(CHOICES) : <p>Nothing to choose for this class.</p>)}
            {step === SPELLS && (reqs.some((r) => stepOf(r) === SPELLS) ? requirementsOf(SPELLS) : <p>No spells to choose.</p>)}

            {step === EQUIPMENT && (
              <>
                {equipmentPicker('class', `${cls?.name ?? 'Class'} equipment`, cls?.startingEquipment)}
                {equipmentPicker('background', 'Background equipment', background?.equipment)}
                {requirementsOf(EQUIPMENT)}
              </>
            )}

            {step === REVIEW && (
              <>
                {problems.length > 0 && (
                  <>
                    <p className="warning">Still to do:</p>
                    <ul>{problems.map((p, i) => <li key={i}>{STEPS[steps[i]]}: {p}</li>)}</ul>
                  </>
                )}
                {result && 'error' in result && <p className="error">{result.error}</p>}
                {result && 'character' in result && (
                  <>
                    <h3>{result.character.name}: {cls?.name} 1, {species?.name}, {background?.name}</h3>
                    <p>Hit points {result.character.manualValues.maxHp}. Speed {result.character.manualValues.speed} ft.
                      {choices.targetLevel > 1 && ` After Create, the level-up screens take you to level ${choices.targetLevel}.`}</p>
                    {result.notes.length > 0 && (
                      <>
                        <h4>To check or apply by hand</h4>
                        <ul>{result.notes.map((n) => <li key={n}>{n}</li>)}</ul>
                      </>
                    )}
                    <h4>Features</h4>
                    {result.character.customEffects.map((e) => (
                      <details key={e.id}><summary>{e.name} <span className="muted">({e.source})</span></summary><p className="feature-text">{e.description || 'No description in the imported data.'}</p></details>
                    ))}
                  </>
                )}
              </>
            )}

            {step !== REVIEW && stepProblems.length > 0 && (
              <div className="creator-problems">
                <p className="warning">Before Next:</p>
                <ul>{stepProblems.map((p, i) => <li key={i}>{p}</li>)}</ul>
              </div>
            )}
          </section>
        )}

        <footer>
          <button disabled={step === CLASS} onClick={() => setStep(step - 1)}>Back</button>
          {step < REVIEW ? (
            <button className="primary" disabled={!data || missingData || stepProblems.length > 0} onClick={() => setStep(step + 1)}>Next</button>
          ) : (
            <button className="primary" disabled={!result || !('character' in result)} onClick={() => result && 'character' in result && onDone(result.character, choices.targetLevel)}>Create</button>
          )}
        </footer>
      </div>
    </div>
  )
}
