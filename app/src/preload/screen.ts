// The player screen's bridge: it only hears the view main builds for it, and can ask for nothing but a full-screen switch.

import { contextBridge, ipcRenderer } from 'electron'
import type { ScreenView } from '../shared/rules/screenView'

// The view can arrive before the page has drawn, so the last one is kept for the first listener.
let last: ScreenView | null = null
const listeners = new Set<(v: ScreenView) => void>()
ipcRenderer.on('screenView', (_e, v: ScreenView) => {
  last = v
  for (const cb of listeners) cb(v)
})

contextBridge.exposeInMainWorld('screenApi', {
  onView(cb: (v: ScreenView) => void): () => void {
    listeners.add(cb)
    if (last) cb(last)
    return () => { listeners.delete(cb) }
  },
  // Switches the window's full screen; it carries no data and gets none back.
  toggleFullScreen(): void {
    ipcRenderer.send('screenFullScreen')
  }
})
