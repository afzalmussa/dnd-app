// The shared map as a player sees it: the DM's baked picture with fog already black, the visible tokens
// and pins. Your own tokens have a ring; when the DM allows it, drag one to a revealed cell. The DM's
// side decides: a refused move is shown here in words, and the token stays where the DM has it.

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import type { PlayerMap } from '../../../shared/rules/playerMap'
import type { PublicMap } from '../../../shared/rules/screenView'
import { MapLayers } from './MapLayers'

interface Drag { id: string; fromCol: number; fromRow: number; col: number; row: number; startCol: number; startRow: number }

export function PlayerMapView({ map, picture }: { map: PlayerMap; picture: { id: string; src: string } | null }) {
  const overlay = useRef<HTMLDivElement>(null)
  const dragRef = useRef<Drag | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [pending, setPending] = useState<{ id: string; col: number; row: number } | null>(null)
  const [refusal, setRefusal] = useState('')
  const { size, offsetX, offsetY } = map.grid
  const { width, height } = map.picture

  // The DM's next map is the truth: it shows where the token ended up.
  useEffect(() => { setPending(null) }, [map])

  const setBoth = (d: Drag | null) => { dragRef.current = d; setDrag(d) }
  // Same arithmetic as the DM's editor: the overlay is the picture, scaled to the screen.
  const cellAt = (e: { clientX: number; clientY: number }) => {
    const r = overlay.current!.getBoundingClientRect()
    return {
      col: Math.floor((((e.clientX - r.left) * width) / r.width - offsetX) / size),
      row: Math.floor((((e.clientY - r.top) * height) / r.height - offsetY) / size)
    }
  }

  if (!picture || picture.id !== map.picture.id) return <p className="muted small" role="status">Loading the map…</p>

  const view: PublicMap = {
    image: { id: map.picture.id, width, height }, cols: map.cols, rows: map.rows, grid: map.grid, fog: map.fog,
    tokens: map.tokens.filter((t) => t.id !== pending?.id && t.id !== drag?.id).map(({ mine: _mine, ...t }) => t),
    templates: map.templates, pins: map.pins
  }
  const box = (col: number, row: number, n: number): CSSProperties =>
    ({ position: 'absolute', left: offsetX + col * size, top: offsetY + row * size, width: n * size, height: n * size, boxSizing: 'border-box', pointerEvents: 'none' })
  const line = Math.max(2, size / 10)
  const ghost = drag ? { id: drag.id, col: drag.fromCol + drag.col - drag.startCol, row: drag.fromRow + drag.row - drag.startRow } : pending
  const ghostToken = ghost && map.tokens.find((t) => t.id === ghost.id)

  function down(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return // a locked map still lets the drag start, so the DM's refusal is shown
    const c = cellAt(e)
    const t = map.tokens.find((x) => x.mine && c.col >= x.col && c.col < x.col + x.size && c.row >= x.row && c.row < x.row + x.size)
    if (!t) return
    e.currentTarget.setPointerCapture(e.pointerId)
    setRefusal('')
    setBoth({ id: t.id, fromCol: t.col, fromRow: t.row, col: c.col, row: c.row, startCol: c.col, startRow: c.row })
  }

  function move(e: ReactPointerEvent<HTMLDivElement>) {
    const d = dragRef.current
    if (d) setBoth({ ...d, ...cellAt(e) })
  }

  function up(e: ReactPointerEvent<HTMLDivElement>) {
    const d = dragRef.current
    setBoth(null)
    if (!d) return
    const c = cellAt(e)
    const col = d.fromCol + c.col - d.startCol
    const row = d.fromRow + c.row - d.startRow
    if (col === d.fromCol && row === d.fromRow) return
    setPending({ id: d.id, col, row })
    setTimeout(() => setPending((p) => (p?.id === d.id && p.col === col && p.row === row ? null : p)), 5000) // a lost answer must not leave the ghost
    window.api.liveMove(d.id, col, row).then(
      (r) => { if (!r.ok) { setRefusal(r.error); setPending(null) } },
      (err: Error) => { setRefusal(err.message); setPending(null) }
    )
  }

  return (
    <>
      <div className="map-stage player-map">
        <div className="map-zoom">
          <MapLayers map={view} fogOpacity={1} src={picture.src}>
            <div ref={overlay} className="map-overlay" style={{ position: 'absolute', inset: 0, touchAction: 'none', cursor: map.canMove ? 'grab' : 'default' }}
              onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setBoth(null)} onLostPointerCapture={() => setBoth(null)}>
              {map.tokens.filter((t) => t.mine && t.id !== ghost?.id).map((t) => (
                <div key={t.id} className="map-own-ring" style={{ ...box(t.col, t.row, t.size), borderRadius: '50%', outline: `${line}px solid #ffd54a` }} />
              ))}
              {ghost && ghostToken && (
                <div className="map-token-ghost" style={{ ...box(ghost.col, ghost.row, ghostToken.size), borderRadius: '50%', background: ghostToken.color, opacity: 0.55, border: `${line}px solid #ffd54a` }} />
              )}
            </div>
          </MapLayers>
        </div>
      </div>
      {refusal && <p className="warning small map-refusal" role="alert">{refusal}</p>}
    </>
  )
}
