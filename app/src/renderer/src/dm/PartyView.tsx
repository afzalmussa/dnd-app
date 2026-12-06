// DM view: every party sheet at a glance. Read-only; it never changes a character file.

import { useEffect, useState } from 'react'
import type { Campaign } from '../../../shared/api'
import { campaignDate, MAX_WEATHER, parseMonths, readCalendar, type Calendar } from '../../../shared/rules/calendar'
import type { PartyMember } from '../../../shared/rules/party'
import { NumberInput } from '../common/Inputs'

export function PartyView({ onClose }: { onClose: () => void }) {
  const [party, setParty] = useState<PartyMember[]>([])
  const [folder, setFolder] = useState('')
  const [role, setRole] = useState<'player' | 'dm'>('player')
  const [campaign, setCampaign] = useState<Campaign | null>(null)
  const [minutes, setMinutes] = useState<number | null>(60)
  const [error, setError] = useState('')
  const [weather, setWeather] = useState<string | null>(null) // typed but not saved; null shows the file's
  const [editCalendar, setEditCalendar] = useState(false)

  async function refresh() {
    try {
      const [members, settings, clock] = await Promise.all([window.api.listParty(), window.api.getSettings(), window.api.getCampaign()])
      setParty(members)
      setFolder(settings.dmFolder)
      setRole(settings.role)
      setCampaign(clock)
    } catch (e) {
      setError((e as Error).message)
    }
  }
  useEffect(() => {
    void refresh()
    const timer = setInterval(refresh, 5000) // sheets change during play
    return () => clearInterval(timer)
  }, [])

  async function changeFolder() {
    const next = await window.api.chooseFolder('dmFolder')
    if (next) void refresh()
  }

  async function save(change: () => Promise<Partial<Campaign>> | Partial<Campaign>): Promise<boolean> {
    try {
      await window.api.setCampaign(await change())
      setError('')
      await refresh()
      return true
    } catch (e) {
      setError((e as Error).message)
      return false
    }
  }

  // Read again first: the screen's copy is empty if the file was half synced at the last refresh.
  const advance = (by: number) => save(async () => ({ gameMinutes: ((await window.api.getCampaign())?.gameMinutes ?? 0) + by }))

  async function saveWeather() {
    if (weather !== null && (await save(() => ({ weather })))) setWeather(null)
  }

  return (
    <div className="modal-backdrop">
      <div className="modal levelup party-view">
        <header>
          <h2>DM view: the party</h2>
          <button className="small" onClick={changeFolder}>Choose folder…</button>
          <button className="small" onClick={refresh}>Refresh</button>
          <button className="small" onClick={onClose}>Close</button>
        </header>
        <p className="muted small">Reading sheets from <code>{folder}</code> (read-only, refreshes every 5 seconds).</p>
        <div className="play-controls">
          <span className="small-label">Campaign clock</span>
          <strong>{campaign ? campaignDate(campaign, campaign.gameMinutes) : 'not set'}</strong>
          {campaign?.weather && <span className="campaign-weather">{campaign.weather}</span>}
          {role === 'dm' ? (
            <>
              <NumberInput value={minutes} min={0} onChange={setMinutes} />
              <span className="muted small">min</span>
              <button className="small" onClick={() => advance(minutes ?? 0)}>Advance</button>
              <button className="small" onClick={() => save(() => ({ gameMinutes: 0 }))} title="Back to Day 1, 00:00">Reset</button>
            </>
          ) : <span className="muted small">Set this PC as the DM in Settings to move the clock.</span>}
        </div>
        {role === 'dm' && (
          <>
            <form className="play-controls" onSubmit={(e) => { e.preventDefault(); void saveWeather() }}>
              <label className="small-label" htmlFor="weather">Weather</label>
              <input id="weather" type="text" className="text-input" maxLength={MAX_WEATHER} value={weather ?? campaign?.weather ?? ''} onChange={(e) => setWeather(e.target.value)} />
              <button className="small" aria-label="Save weather">Save</button>
              <button type="button" className="small" aria-expanded={editCalendar} onClick={() => setEditCalendar(!editCalendar)}>Calendar…</button>
            </form>
            {editCalendar && (
              <CalendarForm
                calendar={campaign?.calendar ?? null}
                onSave={async (calendar) => { if (await save(() => ({ calendar }))) setEditCalendar(false) }}
              />
            )}
          </>
        )}
        {error && <p className="error">{error}</p>}
        <section>
          {party.length === 0 && <p className="muted">No character files found in that folder.</p>}
          <table className="party-table">
            <thead>
              <tr><th>Character</th><th>Class</th><th>HP</th><th>AC</th><th>Passive Perc.</th><th>Init.</th><th>Speed</th><th>Spell slots left</th><th>Resources</th><th>Conditions and effects</th></tr>
            </thead>
            <tbody>
              {party.map((m) => m.readable ? (
                <tr key={m.fileName}>
                  <td><strong>{m.name}</strong><div className="muted small">{m.player}</div></td>
                  <td>{m.classLabel}</td>
                  <td className={m.hp.max > 0 && m.hp.current <= m.hp.max / 4 ? 'low' : ''}>
                    {m.hp.current}/{m.hp.max}{m.hp.temp > 0 && <span className="muted"> +{m.hp.temp} temp</span>}
                  </td>
                  <td>{m.armorClass}</td>
                  <td>{m.passivePerception}</td>
                  <td>{m.initiative >= 0 ? `+${m.initiative}` : m.initiative}</td>
                  <td>{m.speed ?? '?'} ft</td>
                  <td>{m.slots.length === 0 ? '–' : m.slots.map((s) => `L${s.level}: ${s.left}/${s.max}`).join('  ')}</td>
                  <td>{m.resources.length === 0 ? '–' : m.resources.map((r) => <div key={r.name}>{r.name} {r.left}/{r.max}</div>)}</td>
                  <td>
                    {[...m.conditions, ...(m.exhaustion ? [`Exhaustion ${m.exhaustion}`] : []), ...m.activeEffects, ...(m.inspiration ? ['Heroic Inspiration'] : [])].join(', ') || '–'}
                  </td>
                </tr>
              ) : (
                <tr key={m.fileName}><td>{m.fileName}</td><td colSpan={9} className="error">{m.error}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  )
}

// Holds its own copy while open, so the 5 second refresh does not undo the typing.
function CalendarForm({ calendar, onSave }: { calendar: Calendar | null; onSave: (calendar: Calendar | null) => void }) {
  const [text, setText] = useState(calendar?.months.map((m) => `${m.name} ${m.days}`).join('\n') ?? '')
  const [year, setYear] = useState<number | null>(calendar?.year ?? 1)
  const [month, setMonth] = useState(calendar?.month ?? 0)
  const [day, setDay] = useState<number | null>(calendar?.day ?? 1)
  const [problems, setProblems] = useState<string[]>([])
  const { months } = parseMonths(text)
  const startMonth = Math.max(0, Math.min(month, months.length - 1))

  function submit() {
    const parsed = parseMonths(text)
    if (parsed.problems.length) return setProblems(parsed.problems)
    const next = readCalendar({ months: parsed.months, year, month: startMonth, day })
    if (!next) return setProblems(['The start date needs a year, and a day that is in the chosen month.'])
    setProblems([])
    onSave(next)
  }

  return (
    <section className="calendar-form">
      <label className="small-label" htmlFor="months">Months, one per line with its days (a festival is a month of 1 day)</label>
      <textarea id="months" className="text-input" rows={8} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="play-controls">
        <span className="small-label">Date of Day 1</span>
        <label>Day <NumberInput value={day} min={1} onChange={setDay} /></label>
        <label>Month <select value={startMonth} onChange={(e) => setMonth(Number(e.target.value))}>
          {months.map((m, i) => <option key={i} value={i}>{m.name}</option>)}
        </select></label>
        <label>Year <NumberInput value={year} onChange={setYear} /></label>
        <button className="small" onClick={submit}>Save calendar</button>
        {calendar && <button className="small danger" onClick={() => { if (confirm('Remove the calendar? The clock goes back to day numbers.')) onSave(null) }}>Remove calendar</button>}
      </div>
      {problems.map((p) => <p key={p} className="error small">{p}</p>)}
    </section>
  )
}
