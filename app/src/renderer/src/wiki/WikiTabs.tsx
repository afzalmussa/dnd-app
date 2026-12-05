// The strip of open pages above the wiki page: click to show, × or middle-click to close, drag to reorder.

import { useState } from 'react'
import type { WikiTab } from '../../../shared/wiki/tabs'

const label = (t: WikiTab): string => (t.path ? t.path.split('/').pop()!.replace(/\.md$/i, '') : 'New tab')

export function WikiTabs(props: {
  tabs: WikiTab[]; active: number
  onSelect: (i: number) => void; onClose: (i: number) => void; onAdd: () => void; onMove: (from: number, to: number) => void
}) {
  const [dragged, setDragged] = useState<number | null>(null)
  return (
    <div className="wiki-tabs" role="tablist">
      {props.tabs.map((t, i) => (
        <div key={i} role="tab" aria-selected={i === props.active} className={`wiki-tab ${i === props.active ? 'on' : ''}`} title={t.path}
          draggable onDragStart={(e) => { setDragged(i); e.dataTransfer.effectAllowed = 'move' }} onDragEnd={() => setDragged(null)}
          onDragOver={(e) => { if (dragged !== null) e.preventDefault() }}
          onDrop={(e) => { e.preventDefault(); if (dragged !== null) props.onMove(dragged, i); setDragged(null) }}
          onMouseDown={(e) => { if (e.button === 1) e.preventDefault() }} // no autoscroll on middle-click
          onAuxClick={(e) => { if (e.button === 1) props.onClose(i) }}
          onClick={() => props.onSelect(i)}>
          <span>{label(t)}</span>
          <button className="wiki-tab-close" aria-label="Close tab" onClick={(e) => { e.stopPropagation(); props.onClose(i) }}>×</button>
        </div>
      ))}
      <button className="small wiki-tab-add" title="New tab" onClick={props.onAdd}>+</button>
    </div>
  )
}
