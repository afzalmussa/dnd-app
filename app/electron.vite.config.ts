// Build settings for the three parts of an Electron app:
//   main     - the Node.js process that owns windows and files (src/main)
//   preload  - a tiny bridge that exposes a safe API to the page (src/preload)
//   renderer - the React user interface (src/renderer)
// The preload and the renderer each have two entries: the app window and the player screen.
import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

// In the players' build the DM's screens are swapped for an empty stub, so their code is not shipped.
const dm = resolve(__dirname, 'src/renderer/src/dm')
const playerAlias =
  process.env.VITE_EDITION === 'player'
    ? [
        { find: './dm/EncountersTab', replacement: resolve(dm, 'stub.tsx') },
        { find: './dm/PartyView', replacement: resolve(dm, 'stub.tsx') },
        { find: './dm/SoundboardTab', replacement: resolve(dm, 'stub.tsx') }
      ]
    : []

export default defineConfig({
  main: {},
  preload: {
    build: { rolldownOptions: { input: { index: resolve(__dirname, 'src/preload/index.ts'), screen: resolve(__dirname, 'src/preload/screen.ts') } } }
  },
  renderer: {
    plugins: [react()],
    resolve: { alias: playerAlias },
    build: { rolldownOptions: { input: { index: resolve(__dirname, 'src/renderer/index.html'), screen: resolve(__dirname, 'src/renderer/screen.html') } } }
  }
})
