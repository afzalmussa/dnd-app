// What the players see: nothing (black), a handout, or a map, with the initiative order at the side
// when the DM shows it. Double-click toggles full screen.

import { useEffect, useState } from 'react'
import type { ScreenView } from '../../../shared/rules/screenView'
import { MapLayers } from '../maps/MapLayers'

declare global {
  interface Window {
    screenApi?: { onView(cb: (v: ScreenView) => void): () => void }
  }
}

function toggleFullScreen() {
  if (document.fullscreenElement) void document.exitFullscreen()
  else void document.documentElement.requestFullscreen()
}

export function ScreenApp() {
  const [view, setView] = useState<ScreenView | null>(null)
  useEffect(() => window.screenApi?.onView(setView), [])
  const show = view?.show ?? { kind: 'blank' as const }
  return (
    <div className="screen" onDoubleClick={toggleFullScreen}>
      <main className="screen-main">
        {show.kind === 'map' && <MapLayers map={show.map} fogOpacity={1} />}
        {show.kind === 'handout' && (
          <article className="handout">
            <h1>{show.title}</h1>
            {show.image && <img alt="" src={`map-image://img/${show.image.id}`} />}
            {show.text && <p className="handout-text">{show.text}</p>}
          </article>
        )}
      </main>
      {view?.initiative && (
        <aside className="screen-initiative">
          <h2>Round {view.initiative.round}</h2>
          <ol>
            {view.initiative.rows.map((r, i) => <li key={i} className={r.current ? 'current' : ''}>{r.name}</li>)}
          </ol>
        </aside>
      )}
    </div>
  )
}
