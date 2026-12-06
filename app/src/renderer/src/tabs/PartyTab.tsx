// Party tab: join the DM's live table, take from the party stash, and read the quests and NPCs the
// DM revealed. Everything shown here came through the link and is drawn as plain text.

import { useState } from 'react'
import type { Coins } from '../../../shared/schema/character'
import { Section } from '../common/Inputs'
import { joinTable, useLiveView } from '../LiveSync'
import { PlayerMapView } from '../maps/PlayerMapView'
import { useSheet } from '../SheetContext'
import { useStoredState } from '../storedState'

const DENOMINATIONS = ['cp', 'sp', 'ep', 'gp', 'pp'] as const
const STATUS = { active: 'Active', done: 'Done', failed: 'Failed' }
const coinText = (c: Coins) => DENOMINATIONS.filter((k) => c[k] > 0).map((k) => `${c[k]} ${k}`).join(', ')

export function PartyTab() {
  const { character } = useSheet()
  const { view, status, seenAt, map, picture } = useLiveView()
  const [address, setAddress] = useStoredState('live.address', '')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const connected = status?.state === 'connected'
  const live = status !== null && status.state !== 'closed' // a link is up or coming back

  async function join() {
    setBusy(true)
    const r = await joinTable(address, code, character.id).catch((e: Error) => ({ ok: false as const, error: e.message }))
    setBusy(false)
    setError(r.ok ? '' : r.error)
    if (r.ok) setCode('')
  }

  async function take(id: string) {
    const r = await window.api.liveClaim(id).catch((e: Error) => ({ ok: false as const, error: e.message }))
    setError(r.ok ? '' : r.error)
  }

  const line = connected ? `Connected as ${view?.you ?? character.name}`
    : status?.state === 'reconnecting' ? 'Reconnecting…'
    : `Not connected${status?.reason ? `: ${status.reason}` : ''}`

  return (
    <div className="tab-body party-tab">
      <Section title="Join the table">
        <form className="play-controls" onSubmit={(e) => { e.preventDefault(); void join() }}>
          <label>Address<input type="text" className="text-input" placeholder="192.168.1.20:47474" value={address} onChange={(e) => setAddress(e.target.value)} /></label>
          <label>Code<input type="text" className="text-input" placeholder="ABCD-EFGH" value={code} onChange={(e) => setCode(e.target.value)} /></label>
          <button type="submit" className="primary small" disabled={busy || !address.trim() || !code.trim()}>Join</button>
          {live && <button type="button" className="small" onClick={() => void window.api.liveLeave()}>Leave</button>}
        </form>
        <p className="live-status" role="status">{line}</p>
        {error && <p className="warning small" role="alert">{error}</p>}
        {view && !connected && seenAt !== null && <p className="muted small">Last seen {new Date(seenAt).toLocaleString()}; not connected</p>}
      </Section>
      {connected && map && <Section title="Map" className="party-map"><PlayerMapView map={map} picture={picture} /></Section>}
      {view && <>
        <Section title="Party stash" className="party-stash">
          <ul className="prepared-list">
            {view.stash.items.map((i) => (
              <li key={i.id}>
                <strong>{i.name} ×{i.quantity}</strong>
                <span className="muted small">{[i.weight ? `${i.weight} lb` : '', i.notes].filter(Boolean).join(' · ')}</span>
                {connected && <span className="actions"><button className="small" onClick={() => void take(i.id)}>Take</button></span>}
              </li>
            ))}
          </ul>
          {view.stash.items.length === 0 && <p className="muted small">No items in the stash.</p>}
          <p>Coins: <strong>{coinText(view.stash.coins) || 'none'}</strong> <span className="muted small">(the DM splits them)</span></p>
        </Section>
        <Section title="Quests" className="party-quests">
          {view.quests.length === 0 && <p className="muted small">No quests yet.</p>}
          {view.quests.map((q) => (
            <article key={q.id}>
              <h4>{q.title} <span className="muted small">{STATUS[q.status]}</span></h4>
              <p className="party-text">{q.text}</p>
            </article>
          ))}
        </Section>
        <Section title="NPCs" className="party-npcs">
          {view.npcs.length === 0 && <p className="muted small">No NPCs yet.</p>}
          {view.npcs.map((n) => (
            <article key={n.id}>
              <h4>{n.name}</h4>
              <p className="party-text">{n.text}</p>
            </article>
          ))}
        </Section>
      </>}
    </div>
  )
}
