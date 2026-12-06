// The DM's view of one battle map: the picture with its grid, fog (dimmed, not black), every token
// (hidden ones dashed) and the tools that act on it. A drag is one change, made when the button is
// released. Zoom (wheel) and pan (right-drag) are view only and never saved.

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { addPin, addTemplate, distanceFt, editPin, gridDims, moveToken, setRevealed, templateCells, type GameMap, type Template } from '../../../shared/rules/maps'
import type { PublicMap } from '../../../shared/rules/screenView'
import { MapLayers } from '../maps/MapLayers'

export type MapTool = 'move' | 'reveal' | 'hide' | 'measure' | 'template' | 'pin'

type Cell = { col: number; row: number }
type Drag =
  | { kind: 'token'; id: string; from: Cell; to: Cell; col: number; row: number }
  | { kind: 'fog'; on: boolean; from: Cell; to: Cell }
  | { kind: 'measure'; from: Cell }
  | { kind: 'pin'; id: string; x: number; y: number; startX: number; startY: number; moved: boolean }
  | { kind: 'aim'; x: number; y: number; angle: number }
  | { kind: 'pan'; x: number; y: number; startX: number; startY: number }

// Everything on the map, as MapLayers wants it; the DM sees all of it, so this is not publicMap.
export function dmView(map: GameMap): PublicMap {
  const { cols, rows } = gridDims(map)
  return {
    image: map.image, cols, rows,
    grid: { size: map.grid.size, offsetX: map.grid.offsetX, offsetY: map.grid.offsetY, show: map.grid.show, feet: map.grid.feet },
    fog: map.fog.on ? map.fog.cells : null,
    tokens: map.tokens.map((t) => ({ id: t.id, label: t.label, color: t.color, size: t.size, col: t.col, row: t.row })),
    templates: map.templates.map(({ shown: _shown, ...t }) => t),
    pins: map.pins.map((p) => ({ id: p.id, label: p.label, x: p.x, y: p.y }))
  }
}

export type TemplateSpec = Pick<Template, 'shape' | 'feet' | 'color'>

export function MapEditor({ map, onChange, tool, template, selected = null, onSelect, onOpenPin, children }: {
  map: GameMap; onChange: (edit: (latest: GameMap) => GameMap) => void; tool: MapTool; template?: TemplateSpec; selected?: string | null; onSelect?: (id: string | null) => void; onOpenPin?: (pinId: string) => void; children?: ReactNode
}) {
  const overlay = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ z: 1, x: 0, y: 0 })
  const [drag, setDrag] = useState<Drag | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const [ruler, setRuler] = useState<{ from: Cell; to: Cell } | null>(null) // measuring is local: never saved or sent
  const { size, offsetX, offsetY } = map.grid
  const { cols, rows } = gridDims(map)
  const { width, height } = map.image

  useEffect(() => { setView({ z: 1, x: 0, y: 0 }) }, [map.id])
  useEffect(() => { setRuler(null) }, [tool, map.id])

  // A native listener, because a page-scroll must be cancelled and React's wheel handler cannot.
  useEffect(() => {
    const el = stage.current
    if (!el) return
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      const px = e.clientX - r.left
      const py = e.clientY - r.top
      setView((v) => {
        const z = Math.max(1, Math.min(8, v.z * (e.deltaY < 0 ? 1.15 : 1 / 1.15)))
        return z === 1 ? { z, x: 0, y: 0 } : { z, x: px - ((px - v.x) * z) / v.z, y: py - ((py - v.y) * z) / v.z }
      })
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])

  const setDragBoth = (d: Drag | null) => { dragRef.current = d; setDrag(d) }
  // The pointer in cell units (3.5 is the middle of the fourth cell).
  const pointAt = (e: { clientX: number; clientY: number }) => {
    const r = overlay.current!.getBoundingClientRect()
    return { x: (((e.clientX - r.left) * width) / r.width - offsetX) / size, y: (((e.clientY - r.top) * height) / r.height - offsetY) / size }
  }
  const cellAt = (e: { clientX: number; clientY: number }): Cell => {
    const p = pointAt(e)
    return { col: Math.floor(p.x), row: Math.floor(p.y) }
  }
  // Cube angles snap to the four directions; the rest to whole degrees.
  const aimAngle = (d: { x: number; y: number; angle: number }, e: { clientX: number; clientY: number }, shape: Template['shape']) => {
    const p = pointAt(e)
    if (Math.hypot(p.x - d.x, p.y - d.y) < 0.25) return d.angle
    const a = (Math.atan2(p.y - d.y, p.x - d.x) * 180) / Math.PI
    return Math.round(shape === 'cube' ? Math.round(a / 90) * 90 : a)
  }
  const aimed = (d: Extract<Drag, { kind: 'aim' }>): Template => ({ id: '', shape: template!.shape, feet: template!.feet, color: template!.color, shown: true, x: d.x, y: d.y, angle: template!.shape === 'sphere' ? 0 : d.angle })
  const clampCell = (c: Cell): Cell => ({ col: Math.max(0, Math.min(cols - 1, c.col)), row: Math.max(0, Math.min(rows - 1, c.row)) })

  // The pin whose label is under the pointer (the labels are drawn by MapLayers in the same order as map.pins).
  const pinAt = (e: { clientX: number; clientY: number }) => {
    const els = [...(stage.current?.querySelectorAll('.map-pin') ?? [])].reverse()
    const i = els.findIndex((el) => { const r = el.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom })
    return i < 0 ? undefined : map.pins[map.pins.length - 1 - i]
  }
  // Pin position as a fraction of the picture, kept inside it.
  const pinPoint = (e: { clientX: number; clientY: number }) => {
    const p = pointAt(e)
    return { x: Math.max(0, Math.min(1, (p.x * size + offsetX) / width)), y: Math.max(0, Math.min(1, (p.y * size + offsetY) / height)) }
  }

  function down(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button === 2) {
      e.currentTarget.setPointerCapture(e.pointerId)
      setDragBoth({ kind: 'pan', x: view.x, y: view.y, startX: e.clientX, startY: e.clientY })
      return
    }
    if (e.button !== 0) return
    const c = cellAt(e)
    const pin = tool === 'move' || tool === 'pin' ? pinAt(e) : undefined
    if (pin) {
      onSelect?.(pin.id)
      if (tool === 'pin') return
      e.currentTarget.setPointerCapture(e.pointerId)
      setDragBoth({ kind: 'pin', id: pin.id, x: pin.x, y: pin.y, startX: e.clientX, startY: e.clientY, moved: false })
    } else if (tool === 'pin') {
      const id = crypto.randomUUID()
      const at = pinPoint(e)
      onChange((cur) => addPin(cur, { id, ...at, label: 'Pin', page: null, revealed: false }))
      onSelect?.(id)
    } else if (tool === 'move') {
      const t = [...map.tokens].reverse().find((x) => c.col >= x.col && c.col < x.col + x.size && c.row >= x.row && c.row < x.row + x.size)
      onSelect?.(t?.id ?? null)
      if (!t) return
      e.currentTarget.setPointerCapture(e.pointerId)
      setDragBoth({ kind: 'token', id: t.id, from: c, to: c, col: t.col, row: t.row })
    } else if (tool === 'reveal' || tool === 'hide') {
      e.currentTarget.setPointerCapture(e.pointerId)
      setDragBoth({ kind: 'fog', on: tool === 'reveal', from: clampCell(c), to: clampCell(c) })
    } else if (tool === 'measure') {
      e.currentTarget.setPointerCapture(e.pointerId)
      setRuler({ from: c, to: c })
      setDragBoth({ kind: 'measure', from: c })
    } else if (tool === 'template' && template) {
      e.currentTarget.setPointerCapture(e.pointerId)
      const p = pointAt(e)
      setDragBoth({ kind: 'aim', x: Math.round(p.x * 2) / 2, y: Math.round(p.y * 2) / 2, angle: 0 })
    }
  }

  function move(e: ReactPointerEvent<HTMLDivElement>) {
    const d = dragRef.current
    if (!d) return
    if (d.kind === 'pan') setView((v) => ({ ...v, x: d.x + e.clientX - d.startX, y: d.y + e.clientY - d.startY }))
    else if (d.kind === 'measure') setRuler({ from: d.from, to: cellAt(e) })
    else if (d.kind === 'pin') setDragBoth({ ...d, ...pinPoint(e), moved: d.moved || Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 4 })
    else if (d.kind === 'aim') setDragBoth({ ...d, angle: aimAngle(d, e, template!.shape) })
    else setDragBoth({ ...d, to: d.kind === 'fog' ? clampCell(cellAt(e)) : cellAt(e) })
  }

  function up(e: ReactPointerEvent<HTMLDivElement>) {
    const d = dragRef.current
    setDragBoth(null)
    if (!d || d.kind === 'pan' || d.kind === 'measure') return
    if (d.kind === 'pin') {
      if (!d.moved) onOpenPin?.(d.id)
      else { const at = pinPoint(e); onChange((cur) => editPin(cur, d.id, at)) }
    } else if (d.kind === 'aim') {
      const t = aimed({ ...d, angle: aimAngle(d, e, template!.shape) })
      const id = crypto.randomUUID()
      onChange((cur) => addTemplate(cur, { ...t, id }))
    } else if (d.kind === 'token') {
      const c = cellAt(e)
      const col = d.col + c.col - d.from.col
      const row = d.row + c.row - d.from.row
      onChange((cur) => moveToken(cur, d.id, col, row))
    } else {
      const to = clampCell(cellAt(e))
      onChange((cur) => setRevealed(cur, d.from, to, d.on))
    }
  }

  const box = (c: Cell, n = 1): CSSProperties => ({ position: 'absolute', left: offsetX + c.col * size, top: offsetY + c.row * size, width: n * size, height: n * size, boxSizing: 'border-box', pointerEvents: 'none' })
  const line = Math.max(2, size / 10)
  const rect = drag?.kind === 'fog' ? { c: { col: Math.min(drag.from.col, drag.to.col), row: Math.min(drag.from.row, drag.to.row) }, w: Math.abs(drag.from.col - drag.to.col) + 1, h: Math.abs(drag.from.row - drag.to.row) + 1 } : null
  const preview = drag?.kind === 'aim' && template ? templateCells(map, aimed(drag)) : undefined
  const ghost = drag?.kind === 'token' ? map.tokens.find((t) => t.id === drag.id) : undefined

  return (
    <div className="map-stage" ref={stage}>
      <div className="map-zoom" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})` }}>
        <MapLayers map={dmView(map)} fogOpacity={0.5} highlight={preview}>
          <div ref={overlay} className="map-overlay" data-tool={tool} style={{ position: 'absolute', inset: 0, touchAction: 'none', cursor: tool === 'move' ? 'grab' : 'crosshair' }}
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDragBoth(null)} onLostPointerCapture={() => setDragBoth(null)} onContextMenu={(e) => e.preventDefault()}>
            {map.tokens.filter((t) => t.hidden).map((t) => (
              <div key={t.id} className="map-hidden-token" style={{ ...box(t, t.size), borderRadius: '50%', border: `${line}px dashed #fff`, outline: `${line / 2}px dashed #000` }} />
            ))}
            {map.tokens.filter((t) => t.id === selected).map((t) => (
              <div key={t.id} className="map-selected-token" style={{ ...box(t, t.size), border: `${line}px solid #ffd54a` }} />
            ))}
            {map.pins.filter((p) => p.id === selected).map((p) => (
              <div key={p.id} className="map-selected-pin" style={{ position: 'absolute', left: p.x * width, top: p.y * height, width: 3 * line, height: 3 * line, transform: 'translate(-50%, -50%)', borderRadius: '50%', background: p.revealed ? '#7CFC00' : '#ffd54a', border: `${line / 2}px solid #000`, pointerEvents: 'none' }} />
            ))}
            {drag?.kind === 'pin' && drag.moved && (
              <div className="map-pin-ghost" style={{ position: 'absolute', left: drag.x * width, top: drag.y * height, width: 3 * line, height: 3 * line, transform: 'translate(-50%, -50%)', borderRadius: '50%', background: 'rgba(255,213,74,0.6)', border: `${line / 2}px solid #ffd54a`, pointerEvents: 'none' }} />
            )}
            {rect && <div className="map-fog-preview" style={{ ...box(rect.c), width: rect.w * size, height: rect.h * size, border: `${line}px dashed ${drag?.kind === 'fog' && drag.on ? '#7CFC00' : '#ff5555'}`, background: 'rgba(255,255,255,0.15)' }} />}
            {drag?.kind === 'token' && ghost && (
              <div className="map-token-ghost" style={{ ...box({ col: drag.col + drag.to.col - drag.from.col, row: drag.row + drag.to.row - drag.from.row }, ghost.size), borderRadius: '50%', border: `${line}px solid #ffd54a`, background: 'rgba(255,213,74,0.3)' }} />
            )}
            {ruler && (
              <>
                <svg className="map-ruler" width={width} height={height} style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}>
                  <line x1={offsetX + (ruler.from.col + 0.5) * size} y1={offsetY + (ruler.from.row + 0.5) * size} x2={offsetX + (ruler.to.col + 0.5) * size} y2={offsetY + (ruler.to.row + 0.5) * size} stroke="#ffd54a" strokeWidth={line} />
                </svg>
                <div className="map-measure" style={{ position: 'absolute', left: offsetX + (ruler.to.col + 1.2) * size, top: offsetY + ruler.to.row * size, pointerEvents: 'none', background: 'rgba(0,0,0,0.8)', color: '#fff', padding: '2px 6px', borderRadius: 4, fontFamily: 'sans-serif', fontSize: Math.max(12, size * 0.8), whiteSpace: 'nowrap' }}>{distanceFt(map, ruler.from, ruler.to)} ft</div>
              </>
            )}
            {children}
          </div>
        </MapLayers>
      </div>
    </div>
  )
}
