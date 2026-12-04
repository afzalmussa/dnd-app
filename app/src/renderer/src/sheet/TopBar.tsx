// Top of the sheet: portrait, name, class, HP, hit dice, rests, inspiration, initiative.

import { useEffect, useState } from 'react'
import { formatBonus, initiativeBonus } from '../../../shared/rules/abilities'
import { concentrationDC } from '../../../shared/rules/casting'
import { itemsToRecharge } from '../../../shared/rules/charges'
import { applyDamage, applyHealing, deathSaveResult, gainTempHp } from '../../../shared/rules/hitPoints'
import { healTrigger } from '../../../shared/rules/effects'
import { undoLevelUp } from '../../../shared/rules/levelUndo'
import { longRest, shortRest, spendHitDie } from '../../../shared/rules/rest'
import { classLabel, hitDicePools, maxHp, totalLevel } from '../../../shared/rules/summary'
import { CLASS_NAMES } from '../../../shared/coreRules'
import { ChoiceInput, NumberInput, TextInput, UsesTracker } from '../common/Inputs'
import { RollBox } from '../common/RollBox'
import { LevelUpWizard } from '../levelup/LevelUpWizard'
import { useRulesData } from '../rulesData'
import { useSheet } from '../SheetContext'
import { ConcentrationBar } from './ConcentrationBar'
import { RechargeDialog } from './RechargeDialog'
import { resizeImage } from './portrait'
import { SheetCheck } from './SheetCheck'

// Set while a new character is being levelled up to its starting level.
export interface LevelRun {
  levelTarget?: number
  onLevelRunEnd: () => void
}

export function TopBar({ levelTarget, onLevelRunEnd }: LevelRun) {
  const { character, update, editing } = useSheet()
  const { data } = useRulesData()
  const [amount, setAmount] = useState<number | null>(null)
  const [levelingUp, setLevelingUp] = useState(false)
  const [note, setNote] = useState('')
  const [checking, setChecking] = useState(false)
  const [fileNote, setFileNote] = useState('')
  const [saves, setSaves] = useState<number[]>([]) // concentration save DCs still to be resolved, oldest first
  const [recharging, setRecharging] = useState<string[]>([]) // item rows to ask about after a rest
  useEffect(() => setRecharging([]), [character.id])
  const max = maxHp(character)
  const state = character.state
  const lastLevelUp = character.levelUndo?.at(-1)
  useEffect(() => setSaves([]), [character.id, state.concentration?.spellEntryId])

  function changeHp(kind: 'damage' | 'heal' | 'temp') {
    if (!amount || amount <= 0) return
    const hurts = kind === 'damage' || (kind === 'heal' && !!healTrigger(character))
    // Dropping to 0 HP ends concentration outright, so no save is asked for then.
    if (hurts && state.concentration && amount < state.hpCurrent + state.tempHp) setSaves([...saves, concentrationDC(amount)])
    update((c) => {
      if (kind === 'damage') applyDamage(c, amount)
      if (kind === 'heal') {
        // A curse or boon can turn healing into damage (e.g. a vampire curse). Resistances are ignored if it says so.
        const trigger = healTrigger(c)
        if (trigger) {
          applyDamage(c, amount)
          setNote(`${trigger.effect.name}: the ${amount} healing dealt ${amount} damage instead${trigger.trigger.ignoreResistance ? ' (resistance ignored)' : ''}.`)
        } else {
          applyHealing(c, amount, max)
          setNote('')
        }
      }
      if (kind === 'temp') gainTempHp(c, amount)
    })
    setAmount(null)
  }

  // Resting never changes charges itself: the player says how many each item regained.
  function rest(kind: 'short' | 'long') {
    setRecharging(itemsToRecharge(character, kind).map((i) => i.id))
    update((c) => (kind === 'long' ? longRest(c, max) : shortRest(c, data ?? undefined)))
  }

  async function saveSheet(run: () => Promise<string | null>, done: string) {
    setFileNote('Working…')
    try {
      const where = await run()
      setFileNote(where ? `${done} ${where}` : '')
    } catch (e) {
      setFileNote(`Failed: ${(e as Error).message}`)
    }
  }

  async function choosePortrait(file: File | undefined) {
    if (!file) return
    const dataUrl = await resizeImage(file, 256)
    update((c) => {
      c.portrait = dataUrl
    })
  }

  return (
    <div className="top-bar">
      <div className="portrait">
        {character.portrait ? <img src={character.portrait} alt="" /> : <div className="portrait-empty">No portrait</div>}
        {editing && (
          <div className="portrait-actions">
            <label className="button small">
              Choose…
              <input type="file" accept="image/*" hidden onChange={(e) => choosePortrait(e.target.files?.[0])} />
            </label>
            {character.portrait && (
              <button className="small" onClick={() => update((c) => { c.portrait = null })}>
                Remove
              </button>
            )}
          </div>
        )}
      </div>

      <div className="identity">
        {editing ? (
          <>
            <TextInput className="name-input" value={character.name} onChange={(v) => update((c) => { c.name = v })} />
            <div className="identity-row">
              <label>Species <TextInput value={character.speciesName} onChange={(v) => update((c) => { c.speciesName = v })} /></label>
              <label>Background <TextInput value={character.backgroundName} onChange={(v) => update((c) => { c.backgroundName = v })} /></label>
              <label>Player <TextInput value={character.player} onChange={(v) => update((c) => { c.player = v })} /></label>
            </div>
            <ClassEditor />
          </>
        ) : (
          <>
            <h1>{character.name}</h1>
            <div className="subtitle">{classLabel(character)}</div>
            <div className="muted">
              {[character.speciesName, character.backgroundName].filter(Boolean).join(' · ')}
              {character.player && ` · played by ${character.player}`}
            </div>
          </>
        )}
      </div>

      <div className="hp-box">
        <div className="box-label">Hit Points</div>
        <div className="hp-numbers">
          <div>
            <span className="small-label">Current</span>
            {editing ? (
              <NumberInput value={state.hpCurrent} min={0} onChange={(v) => update((c) => { c.state.hpCurrent = v ?? 0 })} />
            ) : (
              <span className={`hp-current ${state.hpCurrent === 0 ? 'down' : ''}`}>{state.hpCurrent}</span>
            )}
          </div>
          <div>
            <span className="small-label">Max</span>
            {editing ? (
              <NumberInput value={character.manualValues.maxHp} min={1} onChange={(v) => update((c) => { c.manualValues.maxHp = v })} />
            ) : (
              <span className="hp-max">{max || '?'}</span>
            )}
          </div>
          <div>
            <span className="small-label">Temp</span>
            <span className="hp-temp">{state.tempHp}</span>
          </div>
        </div>
        <div className="hp-controls">
          <NumberInput value={amount} min={0} placeholder="Amount" onChange={setAmount} />
          <button className="danger" onClick={() => changeHp('damage')}>Damage</button>
          <button className="good" onClick={() => changeHp('heal')}>Heal</button>
          <button onClick={() => changeHp('temp')}>Temp</button>
        </div>
        {note && <div className="warning small">{note}</div>}
        <ConcentrationBar dc={saves[0]} onHeld={() => setSaves(saves.slice(1))} />
        {state.hpCurrent === 0 && max > 0 && <DeathSaves />}
      </div>

      <div className="hit-dice">
        <div className="box-label">Hit Dice</div>
        {hitDicePools(character).map((pool) => (
          <div className="hit-die-row" key={pool.die}>
            <span>
              d{pool.die}: {pool.total - pool.used} / {pool.total}
            </span>
            {pool.used < pool.total && (
              <RollBox
                sides={pool.die}
                label={`d${pool.die} roll`}
                button="Spend"
                onRoll={(roll) => update((c) => { spendHitDie(c, pool.die, roll, max) })}
              />
            )}
          </div>
        ))}
        {(levelingUp || levelTarget) && <LevelUpWizard target={levelTarget} onClose={() => { setLevelingUp(false); onLevelRunEnd() }} />}
        {checking && <SheetCheck onClose={() => setChecking(false)} />}
        {recharging.length > 0 && <RechargeDialog ids={recharging} onClose={() => setRecharging([])} />}
        <div className="rest-buttons">
          <button onClick={() => setLevelingUp(true)} title="Guided level up: hit points, features, subclass, spells, feats">Level up</button>
          <button onClick={() => rest('short')} title="Resets features that recharge on a short rest">
            Short Rest
          </button>
          <button
            onClick={() => {
              if (confirm('Take a long rest? HP, hit dice, spell slots and features reset.')) {
                rest('long')
              }
            }}
          >
            Long Rest
          </button>
        </div>
        {lastLevelUp && (
          <div className="rest-buttons">
            <button
              className="small"
              onClick={() => {
                if (confirm(`Undo ${lastLevelUp.label}? Changes made by hand since then to classes, hit point maximum, features, spells, ability scores, proficiencies and spell slots are lost. Inventory, coins, notes, conditions and damage stay.`)) {
                  update((c) => { Object.assign(c, undoLevelUp(c)) })
                }
              }}
            >
              Undo level up
            </button>
          </div>
        )}
        <div className="rest-buttons">
          <button className="small" onClick={() => setChecking(true)} title="Find missing class and subclass features and always-prepared spells">Check sheet</button>
          <button className="small" onClick={() => void saveSheet(() => window.api.exportPdf(character), 'Saved')}>Export PDF</button>
          <button className="small" onClick={() => void saveSheet(() => window.api.sendToDm(character), 'Sent to')} title="PDF and character file into the folder shared with your DM">Send to DM</button>
        </div>
        {fileNote && <div className="muted small">{fileNote}</div>}
      </div>

      <div className="top-stats">
        <div className="stat">
          <span className="small-label">Initiative</span>
          <span className="stat-value">{formatBonus(initiativeBonus(character))}</span>
        </div>
        {editing && (
          <label className="small-label">
            Extra initiative
            <NumberInput
              value={character.manualValues.initiativeBonus}
              onChange={(v) => update((c) => { c.manualValues.initiativeBonus = v ?? 0 })}
            />
          </label>
        )}
        <button
          className={`stat inspiration ${state.inspiration ? 'on' : ''}`}
          title="Heroic Inspiration"
          onClick={() => update((c) => { c.state.inspiration = !c.state.inspiration })}
        >
          <span className="small-label">Heroic Insp.</span>
          <span className="stat-value">{state.inspiration ? '★' : '☆'}</span>
        </button>
        <div className="stat">
          <span className="small-label">Level</span>
          <span className="stat-value">{totalLevel(character)}</span>
        </div>
      </div>
    </div>
  )
}

// Hand-entered class list. Several rows means multiclass.
function ClassEditor() {
  const { character, update } = useSheet()
  return (
    <div className="class-editor">
      {character.manualValues.classes.map((cls, i) => (
        <div className="class-row" key={i}>
          <label>
            Class
            <ChoiceInput value={cls.name} options={CLASS_NAMES} onChange={(v) => update((c) => { c.manualValues.classes[i].name = v })} />
          </label>
          <label title="The subclass list arrives with the book import (Milestone 2). Type it for now.">
            Subclass
            <ChoiceInput value={cls.subclass} options={[]} onChange={(v) => update((c) => { c.manualValues.classes[i].subclass = v })} />
          </label>
          <label>
            Lvl
            <NumberInput value={cls.level} min={1} max={20} onChange={(v) => update((c) => { c.manualValues.classes[i].level = v ?? 1 })} />
          </label>
          <label>
            Hit die d
            <select value={cls.hitDie} onChange={(e) => update((c) => { c.manualValues.classes[i].hitDie = Number(e.target.value) })}>
              {[6, 8, 10, 12].map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </label>
          {character.manualValues.classes.length > 1 && (
            <button className="small" onClick={() => update((c) => { c.manualValues.classes.splice(i, 1) })}>
              Remove
            </button>
          )}
        </div>
      ))}
      <button
        className="small"
        onClick={() => update((c) => { c.manualValues.classes.push({ name: '', subclass: '', level: 1, hitDie: 8 }) })}
      >
        Add class (multiclass)
      </button>
    </div>
  )
}

function DeathSaves() {
  const { character, update } = useSheet()
  const saves = character.state.deathSaves
  return (
    <div className="death-saves">
      <span>Death saves</span>
      <span className="small-label">Successes</span>
      <UsesTracker max={3} used={saves.successes} onChange={(n) => update((c) => { c.state.deathSaves.successes = n })} />
      <span className="small-label">Failures</span>
      <UsesTracker max={3} used={saves.failures} onChange={(n) => update((c) => { c.state.deathSaves.failures = n })} />
      {(
        [['success', 'Success'], ['failure', 'Failure'], ['nat20', 'Natural 20'], ['nat1', 'Natural 1']] as const
      ).map(([result, text]) => (
        <button className="small" key={result} onClick={() => update((c) => deathSaveResult(c, result))}>{text}</button>
      ))}
    </div>
  )
}
