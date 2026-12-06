// The DM's view of one battle map: the picture with its grid, fog (dimmed, not black), every token
// (hidden ones dashed) and the tools that act on it. A drag is one change, made when the button is
// released. Zoom (wheel) and pan (right-drag) are view only and never saved.

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { gridDims, moveToken, setRevealed, type GameMap } from '../../../shared/rules/maps'
import type { PublicMap } from '../../../shared/rules/screenView'
import { MapLayers } from '../maps/MapLayers'

export type MapTool = 'move' | 'reveal' | 'hide' | 'measure' | 'template' | 'pin'

type Cell = { col: number; row: number }
type Drag =
  | { kind: 'token'; id: string; from: Cell; to: Cell; col: number; row: number }
  | { kind: 'fog'; on: boolean; from: Cell; to: Cell }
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

export function MapEditor({ map, onChange, tool, selected = null, onSelect, children }: {
  map: GameMap; onChange: (m: GameMap) => void; tool: MapTool; selected?: string | null; onSelect?: (id: string | null) => void; children?: ReactNode
}) {
  const overlay = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ z: 1, x: 0, y: 0 })
  const [drag, setDrag] = useState<Drag | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const { size, offsetX, offsetY } = map.grid
  const { cols, rows } = gridDims(map)
  const { width, height } = map.image

  useEffect(() => { setView({ z: 1, x: 0, y: 0 }) }, [map.id])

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
  const cellAt = (e: { clientX: number; clientY: number }): Cell => {
    const r = overlay.current!.getBoundingClientRect()
    const x = ((e.clientX - r.left) * width) / r.width
    const y = ((e.clientY - r.top) * height) / r.height
    return { col: Math.floor((x - offsetX) / size), row: Math.floor((y - offsetY) / size) }
  }
  const clampCell = (c: Cell): Cell => ({ col: Math.max(0, Math.min(cols - 1, c.col)), row: Math.max(0, Math.min(rows - 1, c.row)) })

  function down(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button === 2) {
      e.currentTarget.setPointerCapture(e.pointerId)
      setDragBoth({ kind: 'pan', x: view.x, y: view.y, startX: e.clientX, startY: e.clientY })
      return
    }
    if (e.button !== 0) return
    const c = cellAt(e)
    if (tool === 'move') {
      const t = [...map.tokens].reverse().find((x) => c.col >= x.col && c.col < x.col + x.size && c.row >= x.row && c.row < x.row + x.size)
      onSelect?.(t?.id ?? null)
      if (!t) return
      e.currentTarget.setPointerCapture(e.pointerId)
      setDragBoth({ kind: 'token', id: t.id, from: c, to: c, col: t.col, row: t.row })
    } else if (tool === 'reveal' || tool === 'hide') {
      e.currentTarget.setPointerCapture(e.pointerId)
      setDragBoth({ kind: 'fog', on: tool === 'reveal', from: clampCell(c), to: clampCell(c) })
    }
  }

  function move(e: ReactPointerEvent<HTMLDivElement>) {
    const d = dragRef.current
    if (!d) return
    if (d.kind === 'pan') setView((v) => ({ ...v, x: d.x + e.clientX - d.startX, y: d.y + e.clientY - d.startY }))
    else setDragBoth({ ...d, to: d.kind === 'fog' ? clampCell(cellAt(e)) : cellAt(e) })
  }

  function up(e: ReactPointerEvent<HTMLDivElement>) {
    const d = dragRef.current
    setDragBoth(null)
    if (!d || d.kind === 'pan') return
    if (d.kind === 'token') {
      const c = cellAt(e)
      const next = moveToken(map, d.id, d.col + c.col - d.from.col, d.row + c.row - d.from.row)
      if (next !== map) onChange(next)
    } else {
      onChange(setRevealed(map, d.from, clampCell(cellAt(e)), d.on))
    }
  }

  const box = (c: Cell, n = 1): CSSProperties => ({ position: 'absolute', left: offsetX + c.col * size, top: offsetY + c.row * size, width: n * size, height: n * size, boxSizing: 'border-box', pointerEvents: 'none' })
  const line = Math.max(2, size / 10)
  const rect = drag?.kind === 'fog' ? { c: { col: Math.min(drag.from.col, drag.to.col), row: Math.min(drag.from.row, drag.to.row) }, w: Math.abs(drag.from.col - drag.to.col) + 1, h: Math.abs(drag.from.row - drag.to.row) + 1 } : null
  const ghost = drag?.kind === 'token' ? map.tokens.find((t) => t.id === drag.id) : undefined

  return (
    <div className="map-stage" ref={stage}>
      <div className="map-zoom" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})` }}>
        <MapLayers map={dmView(map)} fogOpacity={0.5}>
          <div ref={overlay} className="map-overlay" data-tool={tool} style={{ position: 'absolute', inset: 0, touchAction: 'none', cursor: tool === 'move' ? 'grab' : 'crosshair' }}
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDragBoth(null)} onContextMenu={(e) => e.preventDefault()}>
            {map.tokens.filter((t) => t.hidden).map((t) => (
              <div key={t.id} className="map-hidden-token" style={{ ...box(t, t.size), borderRadius: '50%', border: `${line}px dashed #fff`, outline: `${line / 2}px dashed #000` }} />
            ))}
            {map.tokens.filter((t) => t.id === selected).map((t) => (
              <div key={t.id} className="map-selected-token" style={{ ...box(t, t.size), border: `${line}px solid #ffd54a` }} />
            ))}
            {rect && <div className="map-fog-preview" style={{ ...box(rect.c), width: rect.w * size, height: rect.h * size, border: `${line}px dashed ${drag?.kind === 'fog' && drag.on ? '#7CFC00' : '#ff5555'}`, background: 'rgba(255,255,255,0.15)' }} />}
            {drag?.kind === 'token' && ghost && (
              <div className="map-token-ghost" style={{ ...box({ col: drag.col + drag.to.col - drag.from.col, row: drag.row + drag.to.row - drag.from.row }, ghost.size), borderRadius: '50%', border: `${line}px solid #ffd54a`, background: 'rgba(255,213,74,0.3)' }} />
            )}
            {children}
          </div>
        </MapLayers>
      </div>
    </div>
  )
}
