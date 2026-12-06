// The DM's Encounters tab: the party's live health and battle numbers, and the enemies in the fight.
// One compact line per creature. Enemy abilities are chips; hover one to read what it does.
// There are no roll buttons: the DM rolls their own dice.

import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from 'react'
import { CONDITIONS } from '../../../shared/coreRules'
import { countsLevel, rateEncounter, type EncounterXpTable } from '../../../shared/rules/difficulty'
import {
  addMonsters, addPlayer, changeHp, emptyEncounter, loadFight, nextTurn, removeCombatant, saveFight, totalXp, turnOrder,
  type Combatant, type EncounterState, type MonsterStats
} from '../../../shared/rules/encounter'
import { hasLair, markSpent, monsterUses, recharge, returnUse, rollsToRecharge, setInLair, spendUse } from '../../../shared/rules/monsterUses'
import type { Scene } from '../../../shared/rules/dmPrep'
import type { PartyMember } from '../../../shared/rules/party'
import { screenInitiative } from '../../../shared/rules/screenView'
import { NameDialog, NumberInput } from '../common/Inputs'
import { campaignKey, useStoredState } from '../storedState'
import { PreparedTab } from './PreparedTab'
import { LiveTab } from './LiveTab'
import { MapsTab } from './MapsTab'
import { useDmPrep } from './prepStore'
import { SceneEditor } from './SceneEditor'
import { ScreenTab } from './ScreenTab'
import { startScene } from './startScene'
import { StoryTab } from './StoryTab'
import { TablesTab } from './TablesTab'

const VIEWS = { fight: 'Fight', prepared: 'Prepared', tables: 'Tables', live: 'Live table', story: 'Story', maps: 'Maps', screen: 'Player screen' }

const SECTION_TITLES: Record<string, string> = { traits: 'Trait', actions: 'Action', bonusActions: 'Bonus action', reactions: 'Reaction', legendaryActions: 'Legendary' }
const SECTION_ORDER = ['traits', 'actions', 'bonusActions', 'reactions', 'legendaryActions']

function crValue(cr: string | null): number {
  if (!cr) return -1
  return cr.includes('/') ? Number(cr.split('/')[0]) / Number(cr.split('/')[1]) : Number(cr)
}

function passive(senses: string | null): string {
  return senses?.match(/Passive Perception (\d+)/)?.[1] ?? '–'
}

// A chip for each ability; the description appears on hover so it takes no room on the page.
// The description is drawn at a fixed screen position beside the chip, so the table never cuts it off:
// below the chip, or above it when there is no room below, and kept inside the window sideways.
function AbilityChips({ m }: { m: MonsterStats }) {
  const [tip, setTip] = useState<{ key: string; name: string; kind: string; text: string; style: CSSProperties } | null>(null)
  function show(e: ReactMouseEvent<HTMLElement>, key: string, name: string, kind: string, text: string) {
    const r = e.currentTarget.getBoundingClientRect()
    const width = Math.min(416, window.innerWidth - 16)
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8))
    const below = window.innerHeight - r.bottom
    const style: CSSProperties = below >= 260 || below >= r.top ? { left, top: r.bottom + 4, width, maxHeight: Math.max(120, below - 12) } : { left, bottom: window.innerHeight - r.top + 4, width, maxHeight: Math.max(120, r.top - 12) }
    setTip({ key, name, kind, text, style })
  }
  return (
    <span className="ability-chips">
      {SECTION_ORDER.flatMap((key) => (m.sections[key] ?? []).filter((e) => e.name).map((e, i) => (
        <span key={`${key}${i}`} className={`ability-chip kind-${key}`}
          onMouseEnter={(ev) => show(ev, `${key}${i}`, e.name, SECTION_TITLES[key], e.text)} onMouseLeave={() => setTip(null)}>
          {e.name}
        </span>
      )))}
      {tip && (
        <span className="ability-popup" role="tooltip" style={tip.style}>
          <strong>{tip.name}</strong> <span className="muted small">{tip.kind}</span>
          <span className="ability-text">{tip.text}</span>
        </span>
      )}
    </span>
  )
}

// Limited abilities on one line: a dot per use (click to spend or return), a chip per recharge ability.
// On the creature's own turn each spent one reminds the DM to roll for it.
function Uses({ c, m, active, state, onChange }: { c: Combatant; m: MonsterStats; active: boolean; state: EncounterState; onChange: (s: EncounterState) => void }) {
  const uses = monsterUses(m, !!c.inLair)
  const lair = hasLair(m)
  if (!lair && uses.length === 0) return null
  const spent = (key: string) => !!c.spent?.includes(key)
  return (
    <>
      <div className="uses">
        {lair && <label><input type="checkbox" checked={!!c.inLair} onChange={(e) => onChange(setInLair(state, c.id, e.target.checked))} /> In lair</label>}
        {uses.map((u) => (u.kind === 'recharge'
          ? <button key={u.key} className={`small ${spent(u.key) ? 'spent' : ''}`} title={spent(u.key) ? 'Click: ready again' : 'Click: spent'}
              onClick={() => onChange((spent(u.key) ? recharge : markSpent)(state, c.id, u.key))}>{u.label}: {spent(u.key) ? 'spent' : 'ready'}</button>
          : <span key={u.key} className="use">{u.label} {Array.from({ length: u.max }, (_, i) => {
              const ready = i < u.max - (c.used?.[u.key] ?? 0)
              return <button key={i} className="dot" aria-label={`${ready ? 'Spend' : 'Return'} ${u.label}`}
                onClick={() => onChange(ready ? spendUse(state, c.id, u.key, u.max) : returnUse(state, c.id, u.key, u.max))}>{ready ? '●' : '○'}</button>
            })}</span>))}
      </div>
      {active && uses.filter((u) => rollsToRecharge(u) && spent(u.key)).map((u) => (
        <div key={u.key} className="uses recharge-due">
          <span>{u.label}: roll d6: recharges on {u.recharge}</span>
          <button className="small good" onClick={() => onChange(recharge(state, c.id, u.key))}>Recharged</button>
        </div>
      ))}
    </>
  )
}

// A search box that suggests monsters as you type; picking one adds it.
function EnemyPicker({ monsters, onPick }: { monsters: MonsterStats[]; onPick: (m: MonsterStats, count: number) => void }) {
  const [query, setQuery] = useState('')
  const [count, setCount] = useState<number | null>(1)
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const matches = useMemo(() => {
    // Every word typed must appear somewhere in the name, type or "cr N", in any order: "adult dragon" finds "Adult Red Dragon".
    const q = query.trim().toLowerCase()
    const words = q.split(/\s+/).filter(Boolean)
    const crQuery = q.match(/^cr\s*(\S+)$/)?.[1]
    return monsters
      .filter((m) => {
        if (crQuery) return String(m.cr) === crQuery
        const hay = `${m.name} ${m.creatureType} ${m.size}`.toLowerCase()
        return words.every((w) => hay.includes(w))
      })
      .sort((a, b) => Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q)) || crValue(a.cr) - crValue(b.cr) || a.name.localeCompare(b.name))
  }, [monsters, query])
  // The list is fixed to the screen under the search box, so no part of the page can cut it off.
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({})
  function place() {
    const r = box.current?.querySelector('input')?.getBoundingClientRect()
    if (r) setMenuStyle({ left: r.left, top: r.bottom + 4, maxHeight: window.innerHeight - r.bottom - 16 })
  }
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])
  return (
    <div className="enemy-picker" ref={box}>
      <input type="text" className="text-input" placeholder="Add enemy: type a name, type or 'cr 5'…" value={query}
        onFocus={() => { place(); setOpen(true) }} onChange={(e) => { setQuery(e.target.value); place(); setOpen(true) }} />
      <span className="muted small">×</span>
      <NumberInput value={count} min={1} onChange={setCount} />
      {open && matches.length > 0 && (
        <div className="enemy-menu" style={menuStyle}>
          {matches.map((m) => (
            <button key={m.id} className="link-row" onClick={() => { onPick(m, Math.max(1, count ?? 1)); setQuery(''); setOpen(false) }}>
              <span className="chip">CR {m.cr}</span> {m.name} {m._origin !== 'book' && <span className="chip">homebrew</span>} <span className="muted small">{m.creatureType} · AC {m.ac} · HP {m.hp?.average}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// The rating beside Total XP. It says what is missing instead of guessing.
function Difficulty({ table, levels, missing, enemyXp }: { table: EncounterXpTable | null; levels: number[]; missing: string[]; enemyXp: number[] }) {
  if (!enemyXp.some((xp) => xp > 0)) return null
  if (!table) return <span className="muted small">Run the DMG import for difficulty (README)</span>
  const r = rateEncounter(table, levels, enemyXp)
  const at = r ? Math.max(0, r.thresholds.findIndex((t) => t.band === r.band)) : 0
  return (
    <span className="small difficulty">
      {r ? <><strong>{r.band ?? `below ${table.bands[0]}`}</strong> · adjusted {r.adjusted.toLocaleString()} XP ({r.thresholds.slice(at, at + 2).map((t) => `${t.band} ${t.xp.toLocaleString()}`).join(', ')})</> : 'No difficulty: no party sheets'}
      {missing.length > 0 && <span className="muted"> · not counted: {missing.join(', ')}</span>}
      {table.ruleset === '2014' && <span className="muted"> · 2014 DMG numbers (the 2024 DMG is not imported)</span>}
    </span>
  )
}

export function EncountersTab({ onShowWiki }: { onShowWiki: () => void }) {
  const [monsters, setMonsters] = useState<MonsterStats[]>([])
  const [party, setParty] = useState<PartyMember[]>([])
  const [state, setState] = useStoredState<EncounterState>(campaignKey('encounter'), emptyEncounter())
  const [amounts, setAmounts] = useState<Record<string, number | null>>({})
  const [xpTable, setXpTable] = useState<EncounterXpTable | null>() // undefined while loading
  const [view, setView] = useStoredState<string>(campaignKey('encounters.view'), 'fight')
  const [naming, setNaming] = useState(false)
  const [sceneEdit, setSceneEdit] = useState<Scene | null | false>(false) // null: a new scene
  const { prep, change, error, loaded } = useDmPrep()

  useEffect(() => {
    const load = () => void window.api.listMonsters().then((l) => setMonsters(l as MonsterStats[])).catch(() => setMonsters([]))
    load()
    window.addEventListener('content-changed', load) // the content editor opens over this screen
    return () => window.removeEventListener('content-changed', load)
  }, [])
  useEffect(() => { void window.api.getEncounterXp().then(setXpTable).catch(() => setXpTable(null)) }, [])
  useEffect(() => {
    let stop = false
    const load = () => window.api.listParty().then((p) => { if (!stop) setParty(p.filter((x) => x.readable)) }).catch(() => undefined)
    void load()
    const timer = setInterval(load, 5000) // the sheets change as the players play
    return () => { stop = true; clearInterval(timer) }
  }, [])

  // The player screen's turn order follows every change to the fight; main keeps the last one.
  useEffect(() => { void window.api.screenInitiative(screenInitiative(state)).catch(() => undefined) }, [state])

  const byId = useMemo(() => new Map(monsters.map((m) => [m.id, m])), [monsters])
  const live = useMemo(() => new Map(party.map((p) => [p.name, p])), [party])

  // Every party member is in the fight; only their initiative is typed here.
  useEffect(() => {
    let next = state
    for (const p of party) if (!next.combatants.some((c) => c.player && c.name === p.name)) next = addPlayer(next, p.name, null, p.hp.max, p.armorClass)
    if (next !== state) setState(next)
  }, [party])

  const order = turnOrder(state)
  const current = order[state.turn]
  const players = state.combatants.filter((c) => c.player)
  const edit = (id: string, apply: (c: Combatant) => Combatant) => setState({ ...state, combatants: state.combatants.map((c) => (c.id === id ? apply(c) : c)) })
  const hasEnemies = state.combatants.some((c) => !c.player)
  const shown = view in VIEWS ? view : 'fight'
  const rating = (enemyXp: number[]) => xpTable !== undefined && <Difficulty table={xpTable} levels={players.flatMap((c) => live.get(c.name)?.level ?? [])}
    missing={players.filter((c) => !countsLevel(live.get(c.name)?.level)).map((c) => `${c.name} (${live.has(c.name) ? 'no level on the sheet' : 'no sheet'})`)} enemyXp={enemyXp} />

  function save(name: string) {
    const old = prep.encounters.find((s) => s.name.toLowerCase() === name.toLowerCase())
    if (old && !confirm(`Replace the saved fight "${old.name}"?`)) return
    const saved = saveFight(state, name, old?.id) // the same id, so scenes that use this fight keep it
    void change((p) => ({ ...p, encounters: old ? p.encounters.map((s) => (s.id === old.id ? saved : s)) : [...p.encounters, saved] }))
    setNaming(false)
  }

  // The fight is stored at once: starting a scene can switch to the wiki before this screen stores it.
  function start(scene: Scene) {
    const setFight = (s: EncounterState) => { try { localStorage.setItem(campaignKey('encounter'), JSON.stringify(s)) } catch { /* kept on screen */ } setState(s) }
    void startScene(scene, { prep, fight: state, setFight, onShowWiki }).then((message) => { if (message) alert(message) })
  }

  function saveScene(scene: Scene) {
    void change((p) => ({ ...p, scenes: p.scenes.some((s) => s.id === scene.id) ? p.scenes.map((s) => (s.id === scene.id ? scene : s)) : [...p.scenes, scene] }))
    setSceneEdit(false)
  }

  function playerRow(c: Combatant, active: boolean) {
    const p = live.get(c.name)
    const pct = p && p.hp.max > 0 ? Math.max(0, Math.min(100, (p.hp.current / p.hp.max) * 100)) : 0
    return (
      <tr key={c.id} className={`pc ${active ? 'current' : ''}`}>
        <td><NumberInput value={c.initiative} placeholder="Init" onChange={(v) => edit(c.id, (x) => ({ ...x, initiative: v }))} /></td>
        <td className="who"><strong>{c.name}</strong> <span className="chip">PC</span><div className="muted small">{p?.classLabel ?? 'not in the DM folder'}</div></td>
        <td className="hp">
          {p ? <><strong className={pct <= 25 ? 'low' : ''}>{p.hp.current}</strong>/{p.hp.max}{p.hp.temp > 0 && <span className="muted"> +{p.hp.temp}</span>}
            <div className="hpbar"><div style={{ width: `${pct}%` }} /></div></> : '–'}
        </td>
        <td className="line">
          {p ? <>
            AC {p.armorClass} · Init {p.initiative >= 0 ? '+' : ''}{p.initiative} · Passive Perc. {p.passivePerception} · Speed {p.speed ?? '?'} ft
            {p.slots.length > 0 && <> · Slots {p.slots.map((s) => `${s.left}/${s.max}`).join(' ')}</>}
            {p.resources.map((r) => <span key={r.name}> · {r.name} {r.left}/{r.max}</span>)}
            {[...p.conditions, ...(p.exhaustion ? [`Exhaustion ${p.exhaustion}`] : []), ...p.activeEffects].map((k) => <span key={k} className="chip warn">{k}</span>)}
          </> : null}
        </td>
        <td><button className="small danger" title="Remove from this fight" onClick={() => setState(removeCombatant(state, c.id))}>×</button></td>
      </tr>
    )
  }

  function enemyRow(c: Combatant, active: boolean) {
    const m = byId.get(c.monsterId ?? '')
    const pct = c.hpMax > 0 ? (c.hp / c.hpMax) * 100 : 0
    return (
      <tr key={c.id} className={`enemy ${active ? 'current' : ''} ${c.hp === 0 ? 'down' : ''}`}>
        <td><NumberInput value={c.initiative} placeholder="Init" onChange={(v) => edit(c.id, (x) => ({ ...x, initiative: v }))} /></td>
        <td className="who"><strong>{c.name}</strong><div className="muted small">{m ? `${m.size} ${m.creatureType}` : ''}</div></td>
        <td className="hp">
          <strong className={pct <= 25 ? 'low' : ''}>{c.hp}</strong>/{c.hpMax}
          <div className="hpbar enemy"><div style={{ width: `${pct}%` }} /></div>
          <div className="hp-controls">
            <NumberInput value={amounts[c.id] ?? null} min={0} placeholder="amount" onChange={(v) => setAmounts({ ...amounts, [c.id]: v })} />
            <button className="small danger" onClick={() => { setState(changeHp(state, c.id, -(amounts[c.id] ?? 0))); setAmounts({ ...amounts, [c.id]: null }) }}>Dmg</button>
            <button className="small good" onClick={() => { setState(changeHp(state, c.id, amounts[c.id] ?? 0)); setAmounts({ ...amounts, [c.id]: null }) }}>Heal</button>
          </div>
        </td>
        <td className="line">
          {m && <>AC {m.ac} · Init {m.initiative ? (m.initiative.bonus >= 0 ? '+' : '') + m.initiative.bonus : '–'} · Passive Perc. {passive(m.senses)} · Speed {m.speed} · CR {m.cr}
            {m.resistances && <span className="muted"> · Resists {m.resistances}</span>}
            {m.immunities && <span className="muted"> · Immune {m.immunities}</span>}
            {m.vulnerabilities && <span className="muted"> · Vuln. {m.vulnerabilities}</span>}</>}
          <div>
            {c.conditions.map((k) => <span key={k} className="chip warn" title="Click to remove" onClick={() => edit(c.id, (x) => ({ ...x, conditions: x.conditions.filter((y) => y !== k) }))}>{k} ×</span>)}
            <select value="" onChange={(e) => e.target.value && edit(c.id, (x) => ({ ...x, conditions: [...x.conditions, e.target.value] }))}>
              <option value="">+ condition</option>
              {CONDITIONS.filter((k) => !c.conditions.includes(k)).map((k) => <option key={k}>{k}</option>)}
            </select>
          </div>
          {m && <Uses c={c} m={m} active={active} state={state} onChange={setState} />}
          {m && <AbilityChips m={m} />}
        </td>
        <td><button className="small danger" title="Remove" onClick={() => setState(removeCombatant(state, c.id))}>×</button></td>
      </tr>
    )
  }

  return (
    <div className="encounters">
      <div className="tabs">
        {Object.entries(VIEWS).map(([id, label]) => <button key={id} className={shown === id ? 'active' : ''} aria-pressed={shown === id} onClick={() => setView(id)}>{label}</button>)}
      </div>
      {error && <p className="warning small" role="alert">{error}</p>}
      {shown === 'prepared' && <PreparedTab prep={prep} monsters={byId} rating={rating} loaded={loaded}
        onStart={start} onEditScene={setSceneEdit}
        onDeleteScene={(s) => { if (confirm(`Delete the scene "${s.name}"?`)) void change((p) => ({ ...p, scenes: p.scenes.filter((x) => x.id !== s.id) })) }}
        onLoad={(s) => { if (!hasEnemies || confirm(`Replace the enemies in the current fight with "${s.name}"?`)) { setState(loadFight(state, s)); setView('fight') } }}
        onDelete={(s) => { if (confirm(`Delete the saved fight "${s.name}"?`)) void change((p) => ({ ...p, encounters: p.encounters.filter((x) => x.id !== s.id) })) }} />}
      {sceneEdit !== false && <SceneEditor scene={sceneEdit} encounters={prep.encounters} onSave={saveScene} onClose={() => setSceneEdit(false)} />}
      {shown === 'tables' && <TablesTab prep={prep} change={change} loaded={loaded} />}
      {shown === 'live' && <LiveTab />}
      {shown === 'story' && <StoryTab prep={prep} change={change} loaded={loaded} />}
      {shown === 'maps' && <MapsTab state={state} party={party} onShowWiki={onShowWiki} />}
      {shown === 'screen' && <ScreenTab />}
      {naming && <NameDialog title="Save fight" label="Fight name" onSave={save} onClose={() => setNaming(false)} />}
      {shown === 'fight' && <>
      <div className="encounters-bar">
        <strong>Round {state.round}</strong>
        <button className="primary small" disabled={order.length === 0} onClick={() => setState(nextTurn(state))}>Next turn</button>
        {current && <span className="small">Now: <strong>{current.name}</strong></span>}
        <EnemyPicker monsters={monsters} onPick={(m, n) => setState(addMonsters(state, m, n))} />
        <span className="small"><b>Total XP</b> {totalXp(state).toLocaleString()}</span>
        {rating(state.combatants.filter((c) => !c.player).map((c) => c.xp))}
        <button className="small" disabled={!hasEnemies || !loaded} onClick={() => setNaming(true)}>Save fight…</button>
        <button className="small danger" onClick={() => { if (confirm('Remove all enemies and reset the round?')) setState({ ...emptyEncounter(), combatants: state.combatants.filter((c) => c.player).map((c) => ({ ...c, initiative: null })) }) }}>Clear enemies</button>
      </div>
      {monsters.length === 0 && <p className="warning small">No monsters found. Run the Monster Manual import (README).</p>}
      <table className="encounter-table">
        <thead><tr><th>Init</th><th>Who</th><th>Health</th><th>Battle line and abilities (hover an ability for what it does)</th><th /></tr></thead>
        <tbody>{order.map((c, i) => (c.player ? playerRow(c, i === state.turn) : enemyRow(c, i === state.turn)))}</tbody>
      </table>
      </>}
    </div>
  )
}
