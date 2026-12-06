// The DM's random tables: typed or pasted as text, and looked up by the number rolled at the table.

import { useEffect, useMemo, useRef, useState } from 'react'
import { MAX_WEATHER } from '../../../shared/rules/calendar'
import type { DmPrep, RandomTable } from '../../../shared/rules/dmPrep'
import { parseTable, rowFor } from '../../../shared/rules/randomTables'
import { NameDialog } from '../common/Inputs'
import { campaignKey, useStoredState } from '../storedState'

type Change = (update: (p: DmPrep) => DmPrep) => Promise<void>

export function TablesTab({ prep, change, loaded }: { prep: DmPrep; change: Change; loaded: boolean }) {
  const [chosen, setChosen] = useStoredState<string>(campaignKey('encounters.table'), '')
  const [naming, setNaming] = useState<'new' | 'rename' | null>(null)
  const table = prep.tables.find((t) => t.id === chosen) ?? prep.tables[0]
  const update = (id: string, part: Partial<RandomTable>) => change((p) => ({ ...p, tables: p.tables.map((t) => (t.id === id ? { ...t, ...part } : t)) }))

  function name(value: string) {
    if (naming === 'rename' && table) void update(table.id, { name: value })
    else {
      const id = crypto.randomUUID()
      void change((p) => ({ ...p, tables: [...p.tables, { id, name: value, text: '' }] }))
      setChosen(id)
    }
    setNaming(null)
  }

  function remove(t: RandomTable) {
    if (confirm(`Delete the table "${t.name}"?`)) void change((p) => ({ ...p, tables: p.tables.filter((x) => x.id !== t.id) }))
  }

  return (
    <div className="random-tables">
      <div className="table-list">
        <button className="primary small" disabled={!loaded} onClick={() => setNaming('new')}>New table…</button>
        {prep.tables.map((t) => <button key={t.id} className={`link-row ${t === table ? 'on' : ''}`} aria-pressed={t === table} onClick={() => setChosen(t.id)}>{t.name}</button>)}
      </div>
      {table
        ? <TableView key={table.id} table={table} onText={(text) => void update(table.id, { text })} onRename={() => setNaming('rename')} onDelete={() => remove(table)} />
        : <p className="muted small">No tables yet. Press New table…, then type or paste one row per line.</p>}
      {naming && <NameDialog title={naming === 'new' ? 'New table' : 'Rename table'} label="Table name" initial={naming === 'rename' ? table?.name : ''} onSave={name} onClose={() => setNaming(null)} />}
    </div>
  )
}

function TableView({ table, onText, onRename, onDelete }: { table: RandomTable; onText: (text: string) => void; onRename: () => void; onDelete: () => void }) {
  const [text, setText] = useState(table.text)
  const [rolled, setRolled] = useState('')
  const [message, setMessage] = useState('')
  const { rows, die, problems } = useMemo(() => parseTable(text), [text])
  const n = rolled === '00' ? 100 : Number(rolled)
  const hit = rolled ? rowFor(rows, n) : null
  const hitRow = useRef<HTMLTableRowElement>(null)
  useEffect(() => { setMessage(''); hitRow.current?.scrollIntoView({ block: 'nearest' }) }, [rolled])

  // Saved when typing stops, and at once on leaving the box, the table, the screen or the app, so nothing typed is lost.
  const pending = useRef<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  function flush() {
    clearTimeout(timer.current)
    if (pending.current === null) return
    onText(pending.current)
    pending.current = null
  }
  const latest = useRef(flush)
  latest.current = flush
  useEffect(() => {
    const leave = () => latest.current()
    window.addEventListener('beforeunload', leave)
    return () => { window.removeEventListener('beforeunload', leave); leave() }
  }, [])
  function type(value: string) {
    setText(value)
    pending.current = value
    clearTimeout(timer.current)
    timer.current = setTimeout(() => latest.current(), 500)
  }

  async function setWeather(weather: string) {
    try {
      await window.api.setCampaign({ weather })
      setMessage('Weather set.')
    } catch (e) {
      setMessage((e as Error).message)
    }
  }

  return (
    <>
      <div className="table-text">
        <div className="play-controls">
          <strong>{table.name}</strong>
          <button className="small" onClick={onRename}>Rename…</button>
          <button className="small danger" onClick={onDelete}>Delete</button>
        </div>
        <textarea aria-label="Table text" rows={20} value={text} onChange={(e) => type(e.target.value)} onBlur={flush}
          placeholder={'One row per line:\n1-3 First result\n4 Second result\nor with no numbers at all'} />
      </div>
      <div className="table-rows">
        <div className="play-controls">
          <label className="checkbox">Rolled: <input type="text" inputMode="numeric" className="num-input" value={rolled} onChange={(e) => setRolled(e.target.value.replace(/\D/g, ''))} /></label>
          <span role="status" className="small">{rolled && !hit ? `No row for ${rolled}` : message}</span>
        </div>
        <div className="rows-scroll">
          {rows.length > 0 && (
            <table className="encounter-table">
              <thead><tr><th>{die}</th><th>Result</th><th /></tr></thead>
              <tbody>{rows.map((r, i) => (
                <tr key={i} ref={r === hit ? hitRow : undefined} className={r === hit ? 'current' : ''} aria-current={r === hit || undefined}>
                  <td>{r.from === r.to ? r.from : `${r.from}–${r.to}`}</td>
                  <td>{r.text}</td>
                  <td>{r === hit && r.text && <button className="small" onClick={() => void setWeather(r.text.slice(0, MAX_WEATHER))}>Set as weather</button>}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
        {problems.length > 0 && <ul className="warning small">{problems.map((p, i) => <li key={i}>{p}</li>)}</ul>}
      </div>
    </>
  )
}
