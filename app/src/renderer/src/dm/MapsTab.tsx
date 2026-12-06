// The Maps sub-tab: the campaign's battle maps and the tools for the one chosen. Every edit goes through
// useDmPrep().change at once (a drag on release, a button on click, text when the box is left), as a
// function of the latest prep, so nothing waits to be saved and nothing is overwritten by an older copy.

import { useEffect, useState } from 'react'
import type { ScreenSetting } from '../../../shared/rules/dmPrep'
import type { EncounterState } from '../../../shared/rules/encounter'
import {
  addToken, editPin, editTemplate, editToken, gridDims, MAP_LIMITS, newMap, removePin, removeTemplate, removeToken, revealAll, setGrid,
  isRevealed, type GameMap, type Grid, type MapImageRef, type Pin, type Template, type TemplateShape, type Token
} from '../../../shared/rules/maps'
import type { PartyMember } from '../../../shared/rules/party'
import { setPlayersMove, shareMap } from '../../../shared/rules/playerMap'
import { NameDialog } from '../common/Inputs'
import { campaignKey, useStoredState } from '../storedState'
import { openInWiki } from '../wiki/WikiView'
import { MapEditor, type MapTool, type TemplateSpec } from './MapEditor'
import { useLiveMapStatus } from './liveMaps'
import { useDmPrep } from './prepStore'
import { wikiPages } from './startScene'
import { useDraft } from './useDraft'

const BLANK: ScreenSetting = { show: { kind: 'blank' }, initiative: false, enemyNames: false }
const COLORS = ['#d9534f', '#f0ad4e', '#f7e34c', '#5cb85c', '#2fa4a9', '#428bca', '#9b59b6', '#8a8a8a']
const TOOLS: [MapTool, string][] = [['move', 'Move'], ['reveal', 'Reveal'], ['hide', 'Hide'], ['measure', 'Measure'], ['template', 'Template'], ['pin', 'Pin']]
const SHAPES: [TemplateShape, string][] = [['sphere', 'Sphere or cylinder'], ['cube', 'Cube'], ['cone', 'Cone'], ['line', 'Line']]
const shapeName = (s: TemplateShape) => SHAPES.find(([id]) => id === s)![1]

// The first cell not under any token, so new tokens do not pile up.
function freeCell(map: GameMap): { col: number; row: number } {
  const { cols, rows } = gridDims(map)
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      if (!map.tokens.some((t) => col >= t.col && col < t.col + t.size && row >= t.row && row < t.row + t.size)) return { col, row }
    }
  }
  return { col: 0, row: 0 }
}

function token(map: GameMap, label: string, patch: Partial<Token> = {}): Token {
  return { id: crypto.randomUUID(), label: label.slice(0, MAP_LIMITS.label), color: COLORS[map.tokens.length % COLORS.length], size: 1, ...freeCell(map), hidden: false, owner: null, ...patch }
}

// Why setGrid said no, in words.
function gridProblem(g: Grid): string {
  if (![g.size, g.offsetX, g.offsetY, g.feet].every(Number.isFinite)) return 'Type a number.'
  if (g.size < MAP_LIMITS.minCell || g.size > MAP_LIMITS.maxCell) return `Cell size must be from ${MAP_LIMITS.minCell} to ${MAP_LIMITS.maxCell} pixels.`
  if (g.offsetX < 0 || g.offsetX > g.size || g.offsetY < 0 || g.offsetY > g.size) return 'An offset must be from 0 to the cell size.'
  if (g.feet <= 0 || g.feet > MAP_LIMITS.templateFeet) return `Feet per cell must be more than 0 and at most ${MAP_LIMITS.templateFeet}.`
  return `The grid can have at most ${MAP_LIMITS.cells} columns and rows: use a larger cell size.`
}

function GridField({ label, value, onCommit }: { label: string; value: number; onCommit: (n: number) => void }) {
  const [text, setText] = useState(String(value))
  const [seen, setSeen] = useState(value)
  if (seen !== value) { setSeen(value); setText(String(value)) }
  const commit = () => {
    const n = text.trim() === '' ? NaN : Number(text)
    if (n !== value) onCommit(n)
    setText(String(value)) // shows the saved value until the change comes back
  }
  return (
    <label>{label}
      <input type="number" className="num-input" value={text} onChange={(e) => setText(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
    </label>
  )
}

function TokenEditor({ t, onEdit, onRemove }: { t: Token; onEdit: (change: Partial<Omit<Token, 'id' | 'col' | 'row'>>) => void; onRemove: () => void }) {
  const label = useDraft(t.label, (v) => onEdit({ label: v.slice(0, MAP_LIMITS.label) }))
  return (
    <div className="token-editor play-controls">
      <label>Label<input type="text" className="text-input" maxLength={MAP_LIMITS.label} {...label} /></label>
      <span className="swatches" role="group" aria-label="Colour">
        {COLORS.map((c) => <button key={c} className={`swatch ${c === t.color ? 'on' : ''}`} style={{ background: c }} aria-label={`Colour ${c}`} aria-pressed={c === t.color} onClick={() => onEdit({ color: c })} />)}
      </span>
      <label>Size
        <select value={t.size} onChange={(e) => onEdit({ size: Number(e.target.value) })}>
          {Array.from({ length: MAP_LIMITS.tokenSize }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
        </select>
      </label>
      <label className="checkbox"><input type="checkbox" checked={t.hidden} onChange={(e) => onEdit({ hidden: e.target.checked })} /> Hidden</label>
      <button className="small danger" onClick={onRemove}>Remove</button>
    </div>
  )
}

type PageRef = { area: 'notes' | 'party'; path: string }
const pageKey = (p: PageRef) => `${p.area}/${p.path}`

function PinEditor({ p, pages, onEdit, onRemove }: { p: Pin; pages: PageRef[] | null; onEdit: (change: Partial<Omit<Pin, 'id'>>) => void; onRemove: () => void }) {
  const label = useDraft(p.label, (v) => onEdit({ label: v.slice(0, MAP_LIMITS.pinLabel) }))
  const missing = !!p.page && !!pages && !pages.some((x) => pageKey(x) === pageKey(p.page!))
  return (
    <div className="pin-editor play-controls">
      <label>Label<input type="text" className="text-input" maxLength={MAP_LIMITS.pinLabel} {...label} /></label>
      <label>Page
        <select value={p.page ? pageKey(p.page) : ''} onChange={(e) => onEdit({ page: pages?.find((x) => pageKey(x) === e.target.value) ?? null })}>
          <option value="">None</option>
          {p.page && missing && <option value={pageKey(p.page)}>{pageKey(p.page)} (missing)</option>}
          {(pages ?? []).map((x) => <option key={pageKey(x)} value={pageKey(x)}>{x.area === 'notes' ? 'My Notes' : 'Party Wiki'}: {x.path}</option>)}
        </select>
      </label>
      <label className="checkbox"><input type="checkbox" checked={p.revealed} onChange={(e) => onEdit({ revealed: e.target.checked })} /> Revealed</label>
      <button className="small danger" onClick={onRemove}>Remove</button>
      {missing && <span className="warning small" role="status">Page not found</span>}
    </div>
  )
}

export function MapsTab({ state, party, onShowWiki }: { state: EncounterState; party: PartyMember[]; onShowWiki: () => void }) {
  const { prep, change, loaded } = useDmPrep()
  const [chosen, setChosen] = useStoredState(campaignKey('maps.chosen'), '')
  const [tool, setTool] = useState<MapTool>('move')
  const [selected, setSelected] = useState<string | null>(null)
  const [naming, setNaming] = useState<{ image: MapImageRef } | 'rename' | null>(null)
  const [message, setMessage] = useState('')
  const [gridMessage, setGridMessage] = useState('')
  const [spec, setSpec] = useState<TemplateSpec>({ shape: 'sphere', feet: 20, color: COLORS[0] })
  const [feetText, setFeetText] = useState('20')
  const [pages, setPages] = useState<PageRef[] | null>(null)
  const [pinMessage, setPinMessage] = useState('')
  const liveStatus = useLiveMapStatus()

  const maps = prep.maps ?? []
  const map = maps.find((m) => m.id === chosen) ?? maps[0]
  const screen = prep.screen ?? BLANK
  const onScreen = !!map && screen.show.kind === 'map' && screen.show.id === map.id
  const token1 = map?.tokens.find((t) => t.id === selected)
  const pin1 = map?.pins.find((p) => p.id === selected)
  useEffect(() => { void wikiPages().then(setPages) }, [map?.id, pin1?.page?.area, pin1?.page?.path])

  // Edits are made on the latest copy of the map, so a late text save cannot undo a drag.
  const update = (id: string, fn: (m: GameMap) => GameMap) => void change((p) => ({ ...p, maps: (p.maps ?? []).map((m) => (m.id === id ? fn(m) : m)) }))
  const choose = (id: string) => { setChosen(id); setSelected(null); setGridMessage('') }

  async function importImage() {
    setMessage('')
    try {
      const ref = await window.api.importMapImage()
      if (!ref) return
      if ('error' in ref) setMessage(ref.error)
      else setNaming({ image: ref })
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e))
    }
  }

  function create(name: string, image: MapImageRef) {
    const m = newMap(name.slice(0, MAP_LIMITS.title), image, crypto.randomUUID())
    void change((p) => ({ ...p, maps: [...(p.maps ?? []), m] }))
    choose(m.id)
    setNaming(null)
  }

  function remove(m: GameMap) {
    if (!confirm(`Delete the map "${m.name}"?`)) return
    void change((p) => ({
      ...p,
      maps: (p.maps ?? []).filter((x) => x.id !== m.id),
      ...(p.screen?.show.kind === 'map' && p.screen.show.id === m.id ? { screen: { ...p.screen, show: { kind: 'blank' } } } : {})
    }))
  }

  function changeGrid(m: GameMap, patch: Partial<Grid>) {
    const grid = { ...m.grid, ...patch }
    const next = setGrid(m, grid)
    if (!next) { setGridMessage(gridProblem(grid)); return }
    setGridMessage('')
    if (next.fog.cells !== m.fog.cells && !confirm('Changing the grid clears the fog. Go on?')) return
    update(m.id, (cur) => setGrid(cur, { ...cur.grid, ...patch }) ?? cur)
  }

  // Hiding the fog's work from the screen it is shown on cannot be undone, so it is asked first.
  const fogOk = () => !onScreen || confirm('This map is on the player screen. Show everything on it at once?')
  const fogOff = (on: boolean) => { if (!on && !fogOk()) return; update(map!.id, (m) => ({ ...m, fog: { ...m.fog, on } })) }

  function addParty(m: GameMap) {
    update(m.id, (cur) => party
      .filter((p) => p.characterId && !cur.tokens.some((t) => t.owner === p.characterId))
      .reduce((acc, p) => addToken(acc, token(acc, p.name, { owner: p.characterId })), cur))
  }

  function addEnemies(m: GameMap) {
    update(m.id, (cur) => state.combatants
      .filter((c) => !c.player)
      .reduce((acc, c) => (acc.tokens.some((t) => t.label === c.name.slice(0, MAP_LIMITS.label)) ? acc : addToken(acc, token(acc, c.name, { hidden: true, color: '#d9534f' }))), cur))
  }

  function addBlank(m: GameMap) {
    const t = token(m, 'Token')
    update(m.id, (cur) => addToken(cur, { ...t, ...freeCell(cur) }))
    setSelected(t.id)
  }

  // Opens in a new wiki tab the way a scene does, so typed wiki text is saved first; a deleted page is said, not opened.
  async function openPin(id: string) {
    const p = map?.pins.find((x) => x.id === id)
    setPinMessage('')
    if (!p?.page) return
    const found = await wikiPages()
    setPages(found)
    if (!found.some((x) => pageKey(x) === pageKey(p.page!))) { setPinMessage(`Page not found: ${pageKey(p.page)}`); return }
    if (!openInWiki(p.page.area, p.page.path)) onShowWiki()
  }

  const showOnScreen = (m: GameMap) => void change((p) => ({ ...p, screen: { ...(p.screen ?? BLANK), show: { kind: 'map', id: m.id } } }))

  return (
    <div className="maps-tab">
      <div className="maps-list table-list">
        <h4>Maps</h4>
        <button className="primary small" disabled={!loaded} onClick={() => void importImage()}>New map…</button>
        {message && <p className="warning small" role="alert">{message}</p>}
        {maps.map((m) => (
          <button key={m.id} className={`link-row ${m.id === map?.id ? 'on' : ''}`} aria-pressed={m.id === map?.id} onClick={() => choose(m.id)}>
            {m.name}{screen.show.kind === 'map' && screen.show.id === m.id && <span className="muted small"> on screen</span>}
          </button>
        ))}
        {map && <div className="play-controls">
          <button className="small" onClick={() => setNaming('rename')}>Rename</button>
          <button className="small danger" onClick={() => remove(map)}>Delete</button>
        </div>}
      </div>
      {map
        ? <div className="maps-main">
            <div className="play-controls map-tools">
              {TOOLS.map(([id, label]) => <button key={id} className={`small ${tool === id ? 'primary' : ''}`} aria-pressed={tool === id} onClick={() => setTool(id)}>{label}</button>)}
              <button className="small" onClick={() => { if (fogOk()) update(map.id, (m) => revealAll(m, true)) }}>Reveal all</button>
              <button className="small" onClick={() => update(map.id, (m) => revealAll(m, false))}>Hide all</button>
              <label className="checkbox"><input type="checkbox" checked={map.fog.on} onChange={(e) => fogOff(e.target.checked)} /> Fog</label>
              <button className="primary small" disabled={onScreen} onClick={() => showOnScreen(map)}>{onScreen ? 'On screen' : 'Show on screen'}</button>
            </div>
            <div className="play-controls">
              <label className="checkbox"><input type="checkbox" checked={map.players?.shared === true}
                onChange={(e) => { const on = e.target.checked; void change((p) => shareMap(p, map.id, on)) }} /> Shared with players</label>
              <label className="checkbox"><input type="checkbox" checked={map.players?.move === true} disabled={map.players?.shared !== true}
                onChange={(e) => { const on = e.target.checked; void change((p) => setPlayersMove(p, map.id, on)) }} /> Players can move their tokens</label>
              {map.players?.shared === true && liveStatus && <span className="warning small" role="alert">{liveStatus}</span>}
            </div>
            <MapEditor key={map.id} map={map} tool={tool} template={spec} selected={selected} onSelect={(id) => { setSelected(id); setPinMessage('') }} onOpenPin={(id) => void openPin(id)} onChange={(fn) => update(map.id, fn)} />
            <p className="muted small">Scroll to zoom, drag with the right button to move the view. Fogged cells are dimmed here and black on the screen; dashed tokens are hidden from the screen.</p>
            <div className="box map-panel">
              <h4>Templates</h4>
              <div className="play-controls">
                <label>Shape
                  <select value={spec.shape} onChange={(e) => setSpec({ ...spec, shape: e.target.value as TemplateShape })}>
                    {SHAPES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                  </select>
                </label>
                <label>Size (ft)
                  <input type="number" className="num-input" min={5} max={MAP_LIMITS.templateFeet} value={feetText}
                    onChange={(e) => { setFeetText(e.target.value); const n = Number(e.target.value); if (e.target.value.trim() !== '' && n >= 5 && n <= MAP_LIMITS.templateFeet) setSpec({ ...spec, feet: n }) }}
                    onBlur={() => setFeetText(String(spec.feet))} />
                </label>
                <span className="swatches" role="group" aria-label="Template colour">
                  {COLORS.map((c) => <button key={c} className={`swatch ${c === spec.color ? 'on' : ''}`} style={{ background: c }} aria-label={`Template colour ${c}`} aria-pressed={c === spec.color} onClick={() => setSpec({ ...spec, color: c })} />)}
                </span>
              </div>
              <p className="muted small">Choose the Template tool, click the point of origin and drag to aim; letting go adds it.</p>
              <div className="token-list">
                {map.templates.map((t: Template) => (
                  <div key={t.id} className="play-controls template-row">
                    <span className="swatch" style={{ background: t.color }} /> <span>{shapeName(t.shape)}, {t.feet} ft</span>
                    <label className="checkbox"><input type="checkbox" checked={t.shown} onChange={(e) => { const shown = e.target.checked; update(map.id, (m) => editTemplate(m, t.id, { shown })) }} /> Shown on screen</label>
                    {t.shown && map.fog.on && !isRevealed(map, Math.floor(t.x), Math.floor(t.y)) && <span className="muted small">Hidden from the screen: it starts under fog.</span>}
                    <button className="small danger" onClick={() => update(map.id, (m) => removeTemplate(m, t.id))}>Remove</button>
                  </div>
                ))}
              </div>
            </div>
            <div className="box map-panel">
              <h4>Grid</h4>
              <div className="play-controls">
                <GridField label="Cell size" value={map.grid.size} onCommit={(n) => changeGrid(map, { size: n })} />
                <GridField label="Offset X" value={map.grid.offsetX} onCommit={(n) => changeGrid(map, { offsetX: n })} />
                <GridField label="Offset Y" value={map.grid.offsetY} onCommit={(n) => changeGrid(map, { offsetY: n })} />
                <GridField label="Feet per cell" value={map.grid.feet} onCommit={(n) => changeGrid(map, { feet: n })} />
                <label className="checkbox"><input type="checkbox" checked={map.grid.show} onChange={(e) => changeGrid(map, { show: e.target.checked })} /> Show grid</label>
                <span className="small grid-count">{gridDims(map).cols} × {gridDims(map).rows} cells</span>
              </div>
              {gridMessage && <p className="warning small" role="alert">{gridMessage}</p>}
            </div>
            <div className="box map-panel">
              <h4>Pins</h4>
              <p className="muted small">Choose the Pin tool and click the map to place one. With Move, drag a pin, or click one to open its page. Only revealed pins reach the screen, with their label alone.</p>
              <div className="token-list">
                {map.pins.map((p) => (
                  <button key={p.id} className={`link-row ${p.id === selected ? 'on' : ''}`} aria-pressed={p.id === selected} onClick={() => setSelected(p.id)}>
                    {p.label || '(no label)'}{p.revealed && <span className="muted small"> revealed</span>}
                  </button>
                ))}
              </div>
              {pinMessage && <p className="warning small" role="alert">{pinMessage}</p>}
              {pin1 && <PinEditor key={pin1.id} p={pin1} pages={pages} onEdit={(c) => update(map.id, (m) => editPin(m, pin1.id, c))}
                onRemove={() => { update(map.id, (m) => removePin(m, pin1.id)); setSelected(null) }} />}
            </div>
            <div className="box map-panel">
              <h4>Tokens</h4>
              <div className="play-controls">
                <button className="small" onClick={() => addParty(map)}>Add party</button>
                <button className="small" onClick={() => addEnemies(map)}>Add enemies</button>
                <button className="small" onClick={() => addBlank(map)}>Add token</button>
              </div>
              <div className="token-list">
                {map.tokens.map((t) => (
                  <button key={t.id} className={`link-row ${t.id === selected ? 'on' : ''}`} aria-pressed={t.id === selected} onClick={() => setSelected(t.id)}>
                    <span className="swatch" style={{ background: t.color }} /> {t.label || '(no label)'}{t.hidden && <span className="muted small"> hidden</span>}
                  </button>
                ))}
              </div>
              {token1 && <TokenEditor key={token1.id} t={token1} onEdit={(c) => update(map.id, (m) => editToken(m, token1.id, c))}
                onRemove={() => { update(map.id, (m) => removeToken(m, token1.id)); setSelected(null) }} />}
            </div>
          </div>
        : <p className="muted small">Make a map from a picture with New map…. Nothing reaches the player screen until you press Show on screen.</p>}
      {naming && naming !== 'rename' && <NameDialog title="New map" label="Map name" onSave={(n) => create(n, naming.image)} onClose={() => setNaming(null)} />}
      {naming === 'rename' && map && <NameDialog title="Rename map" label="Map name" initial={map.name}
        onSave={(n) => { update(map.id, (m) => ({ ...m, name: n.slice(0, MAP_LIMITS.title) })); setNaming(null) }} onClose={() => setNaming(null)} />}
    </div>
  )
}
