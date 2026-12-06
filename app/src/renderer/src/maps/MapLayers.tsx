// A map as drawn on the player screen (and under the DM's own tools): picture, grid, fog, spell areas,
// tokens and pins, scaled to fit its box. Everything is placed in the picture's own pixels; styles are
// inline so the screen page needs no other style sheet.

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { templateCells, type GameMap } from '../../../shared/rules/maps'
import type { PublicMap } from '../../../shared/rules/screenView'

const fill: CSSProperties = { position: 'absolute', inset: 0 }

// The fog canvas has one pixel per cell plus a border cell on every side, so the strip left of and above
// the grid's offset, and past its last cell, is always dark.
function Fog({ map, opacity }: { map: PublicMap; opacity: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const { cols, rows, fog, grid } = map
  // Drawn before the browser paints, so a resized or new canvas is never seen without its fog.
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx || fog === null) return
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, cols + 2, rows + 2)
    let raw = ''
    try { raw = atob(fog) } catch { /* bad base64: everything stays dark */ }
    for (let i = 0; i < cols * rows; i++) {
      if ((raw.charCodeAt(i >> 3) || 0) & (1 << (i & 7))) ctx.clearRect((i % cols) + 1, Math.floor(i / cols) + 1, 1, 1)
    }
  }, [fog, cols, rows])
  if (fog === null) return null
  return <canvas ref={ref} width={cols + 2} height={rows + 2} style={{
    position: 'absolute', left: grid.offsetX - grid.size, top: grid.offsetY - grid.size,
    width: (cols + 2) * grid.size, height: (rows + 2) * grid.size, imageRendering: 'pixelated', opacity
  }} />
}

// `src` is the picture's address when it is not the stored map picture (the players' baked one).
export function MapLayers({ map, fogOpacity, highlight, src, children }: { map: PublicMap; fogOpacity: number; highlight?: { col: number; row: number }[]; src?: string; children?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState({ scale: 0, x: 0, y: 0 })
  const { width, height } = map.image
  const { size, offsetX, offsetY } = map.grid

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => {
      const scale = Math.min(el.clientWidth / width, el.clientHeight / height)
      setFit({ scale, x: (el.clientWidth - width * scale) / 2, y: (el.clientHeight - height * scale) / 2 })
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [width, height])

  // A new picture is swapped in only once it is decoded, so a large one never shows half drawn.
  const [shown, setShown] = useState<string | null>(null)
  useEffect(() => {
    let stop = false
    const img = new Image()
    img.src = src ?? `map-image://img/${map.image.id}`
    img.decode().then(() => { if (!stop) setShown(map.image.id) }, () => { if (!stop) setShown(null) })
    return () => { stop = true }
  }, [map.image.id, src])

  const cell = (col: number, row: number, n = 1): CSSProperties => ({ position: 'absolute', left: offsetX + col * size, top: offsetY + row * size, width: n * size, height: n * size })
  const line = Math.max(1, 1 / (fit.scale || 1))
  const asGame = { image: map.image, grid: map.grid } as GameMap // templateCells reads only the picture size and grid

  return (
    <div ref={box} className="map-layers" style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', left: fit.x, top: fit.y, width, height, transform: `scale(${fit.scale})`, transformOrigin: '0 0', overflow: 'hidden' }}>
        {/* only this map's own picture: an old one never shows under a new map's fog */}
        {shown === map.image.id && <img decoding="async" alt="" src={src ?? `map-image://img/${shown}`} style={{ ...fill, width: '100%', height: '100%' }} draggable={false} />}
        {map.grid.show && <div style={{
          position: 'absolute', left: offsetX, top: offsetY, width: width - offsetX, height: height - offsetY, pointerEvents: 'none',
          backgroundImage: `linear-gradient(to right, rgba(0,0,0,0.5) ${line}px, transparent ${line}px), linear-gradient(to bottom, rgba(0,0,0,0.5) ${line}px, transparent ${line}px)`,
          backgroundSize: `${size}px ${size}px`
        }} />}
        {map.templates.flatMap((t) => templateCells(asGame, { ...t, shown: true }).map((c) => (
          <div key={`${t.id}:${c.col}:${c.row}`} className="map-template-cell" style={{ ...cell(c.col, c.row), background: t.color, opacity: 0.4 }} />
        )))}
        {map.tokens.map((t) => (
          <div key={t.id} className="map-token" title={t.label} style={{
            ...cell(t.col, t.row, t.size), borderRadius: '50%', background: t.color, border: `${Math.max(1, size / 16)}px solid #fff`, boxSizing: 'border-box',
            display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
            color: '#fff', textShadow: '0 0 3px #000', fontSize: Math.max(8, (size * t.size) / 4), fontFamily: 'sans-serif', textAlign: 'center', lineHeight: 1
          }}>{t.label}</div>
        ))}
        <Fog map={map} opacity={fogOpacity} />
        {highlight?.map((c) => <div key={`h${c.col}:${c.row}`} className="map-template-hl" style={{ ...cell(c.col, c.row), outline: `${2 * line}px solid #ffd54a`, outlineOffset: -2 * line }} />)}
        {map.pins.map((p) => (
          <div key={p.id} className="map-pin" style={{
            position: 'absolute', left: p.x * width, top: p.y * height, transform: `translate(-50%, -100%) scale(${1 / (fit.scale || 1)})`, transformOrigin: '50% 100%',
            background: 'rgba(0,0,0,0.75)', color: '#fff', padding: '2px 6px', borderRadius: 4, fontFamily: 'sans-serif', fontSize: 16, whiteSpace: 'nowrap'
          }}>{p.label}</div>
        ))}
        {children}
      </div>
    </div>
  )
}
