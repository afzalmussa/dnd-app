// The player screen: open or close the second window, choose what it shows, and write handouts.
// The screen itself only ever gets what screenView builds from these choices.

import { useEffect, useState } from 'react'
import type { ScreenSetting } from '../../../shared/rules/dmPrep'
import { MAP_LIMITS, type Handout } from '../../../shared/rules/maps'
import { NameDialog } from '../common/Inputs'
import { campaignKey, useStoredState } from '../storedState'
import { useDmPrep } from './prepStore'
import { useDraft } from './useDraft'

const BLANK: ScreenSetting = { show: { kind: 'blank' }, initiative: false, enemyNames: false }

export function ScreenTab() {
  const { prep, change, loaded } = useDmPrep()
  const [open, setOpen] = useState(false)
  const [chosen, setChosen] = useStoredState(campaignKey('screen.handout'), '')
  const [naming, setNaming] = useState(false)
  const [message, setMessage] = useState('')
  useEffect(() => {
    void window.api.screenIsOpen().then(setOpen).catch(() => undefined)
    return window.api.onScreenStatus(setOpen)
  }, [])

  const screen = prep.screen ?? BLANK
  const maps = prep.maps ?? []
  const handouts = prep.handouts ?? []
  const handout = handouts.find((h) => h.id === chosen)
  const showValue = screen.show.kind === 'blank' ? '' : `${screen.show.kind}:${screen.show.id}`

  const setScreen = (patch: Partial<ScreenSetting>) => void change((p) => ({ ...p, screen: { ...(p.screen ?? BLANK), ...patch } }))
  function setShow(value: string) {
    const [kind, id] = [value.slice(0, value.indexOf(':')), value.slice(value.indexOf(':') + 1)]
    setScreen({ show: kind === 'map' || kind === 'handout' ? { kind, id } : { kind: 'blank' } })
  }
  const update = (id: string, patch: Partial<Handout>) => void change((p) => ({ ...p, handouts: (p.handouts ?? []).map((h) => (h.id === id ? { ...h, ...patch } : h)) }))

  function create(title: string) {
    const h: Handout = { id: crypto.randomUUID(), title: title.slice(0, MAP_LIMITS.title), text: '', image: null }
    void change((p) => ({ ...p, handouts: [...(p.handouts ?? []), h] }))
    setChosen(h.id)
    setNaming(false)
  }

  function remove(h: Handout) {
    if (!confirm(`Delete the handout "${h.title}"?`)) return
    void change((p) => ({
      ...p,
      handouts: (p.handouts ?? []).filter((x) => x.id !== h.id),
      ...(p.screen?.show.kind === 'handout' && p.screen.show.id === h.id ? { screen: { ...p.screen, show: { kind: 'blank' } } } : {})
    }))
  }

  async function picture(h: Handout) {
    setMessage('')
    try {
      const ref = await window.api.importMapImage()
      if (!ref) return
      if ('error' in ref) setMessage(ref.error)
      else update(h.id, { image: ref })
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className="screen-tab">
      <div className="play-controls">
        {open
          ? <button className="small" onClick={() => void window.api.screenClose()}>Close the screen</button>
          : <button className="primary small" onClick={() => void window.api.screenOpen()}>Open the screen</button>}
        <label>Show
          <select aria-label="Show" value={showValue} disabled={!loaded} onChange={(e) => setShow(e.target.value)}>
            <option value="">Nothing</option>
            {maps.length > 0 && <optgroup label="Maps">{maps.map((m) => <option key={m.id} value={`map:${m.id}`}>{m.name}</option>)}</optgroup>}
            {handouts.length > 0 && <optgroup label="Handouts">{handouts.map((h) => <option key={h.id} value={`handout:${h.id}`}>{h.title || '(blank)'}</option>)}</optgroup>}
          </select>
        </label>
        <label className="checkbox"><input type="checkbox" checked={screen.initiative} disabled={!loaded} onChange={(e) => setScreen({ initiative: e.target.checked })} /> Initiative</label>
        <label className="checkbox"><input type="checkbox" checked={screen.enemyNames} disabled={!loaded} onChange={(e) => setScreen({ enemyNames: e.target.checked })} /> Enemy names</label>
      </div>
      <p className="muted small">The screen shows only what is chosen here. With a second monitor it opens full screen there; double-click it to switch full screen.</p>
      <div className="story">
        <div className="table-list">
          <h4>Handouts</h4>
          <button className="primary small" disabled={!loaded} onClick={() => setNaming(true)}>New handout…</button>
          {handouts.map((h) => (
            <button key={h.id} className={`link-row ${h.id === chosen ? 'on' : ''}`} aria-pressed={h.id === chosen} onClick={() => setChosen(h.id)}>
              {h.title || '(blank)'}{showValue === `handout:${h.id}` && <span className="muted small"> on screen</span>}
            </button>
          ))}
        </div>
        {handout
          ? <HandoutEditor key={handout.id} handout={handout} message={message} onChange={(patch) => update(handout.id, patch)}
              onPicture={() => void picture(handout)} onShow={() => setScreen({ show: { kind: 'handout', id: handout.id } })} onDelete={() => remove(handout)} />
          : <p className="muted small">Pick a handout or make a new one. Nothing reaches the screen until you press Show.</p>}
      </div>
      {naming && <NameDialog title="New handout" label="Handout title" onSave={create} onClose={() => setNaming(false)} />}
    </div>
  )
}

function HandoutEditor({ handout, message, onChange, onPicture, onShow, onDelete }: {
  handout: Handout; message: string; onChange: (patch: Partial<Handout>) => void; onPicture: () => void; onShow: () => void; onDelete: () => void
}) {
  const title = useDraft(handout.title, (v) => onChange({ title: v }))
  const text = useDraft(handout.text, (v) => onChange({ text: v }))
  return (
    <div className="story-entry">
      <div className="play-controls">
        <label>Title<input type="text" className="text-input" maxLength={MAP_LIMITS.title} {...title} /></label>
        <button className="small" onClick={onPicture}>Picture…</button>
        {handout.image && <button className="small" onClick={() => onChange({ image: null })}>Remove picture</button>}
        <button className="primary small" onClick={onShow}>Show</button>
        <button className="small danger" onClick={onDelete}>Delete</button>
      </div>
      {message && <p className="warning small" role="alert">{message}</p>}
      {handout.image && <img className="handout-preview" alt="Handout picture" src={`map-image://img/${handout.image.id}`} />}
      <label>Handout text<textarea aria-label="Handout text" maxLength={MAP_LIMITS.handoutText} rows={10} {...text} /></label>
    </div>
  )
}
