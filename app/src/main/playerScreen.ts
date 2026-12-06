// The player screen: a second window the DM shows the table, full screen on a second display when there
// is one. It is sent the output of screenView and nothing else; its page has no window.api.

import { app, BrowserWindow, screen } from 'electron'
import { join } from 'node:path'
import { parseInitiative, screenView, type InitiativeInput } from '../shared/rules/screenView'
import { getDmPrep } from './dmPrep'
import { PLAYER_EDITION } from './edition'
import { loadSettings } from './settings'

type Bounds = { x: number; y: number; width: number; height: number }

// The first display that is not the primary one; null with one display.
export function pickDisplay(displays: { id: number; bounds: Bounds }[], primaryId: number): Bounds | null {
  return displays.find((d) => d.id !== primaryId)?.bounds ?? null
}

let win: BrowserWindow | null = null
let lastInitiative: InitiativeInput | null = null
const statusListeners: ((open: boolean) => void)[] = []

function dmOnly(): void {
  if (PLAYER_EDITION || loadSettings().role !== 'dm') throw new Error('The player screen is for the DM.')
}

const alive = (): BrowserWindow | null => (win && !win.isDestroyed() ? win : null)

export const screenOpen = (): boolean => alive() !== null

export function onScreenStatus(f: (open: boolean) => void): void {
  statusListeners.push(f)
}
const tell = (open: boolean) => { for (const f of statusListeners) f(open) }

export function refreshScreen(): void {
  dmOnly()
  const w = alive()
  if (w) w.webContents.send('screenView', screenView(getDmPrep(), lastInitiative))
}

export function setInitiative(raw: unknown): void {
  dmOnly()
  const parsed = parseInitiative(raw)
  if (!parsed) return
  lastInitiative = parsed
  refreshScreen()
}

// Never refused: closing only ever hides what the players see, and the main window's close must not fail.
export function closeScreen(): void {
  alive()?.close()
}

// Double-click on the screen. Only the screen's own page may ask; main window full screen and the
// page's own (HTML) full screen are different things, so main toggles the window itself.
export function toggleScreenFullScreen(sender: unknown): void {
  const w = alive()
  if (w && sender === w.webContents) w.setFullScreen(!w.isFullScreen())
}

export function openScreen(): void {
  dmOnly()
  const open = alive()
  if (open) { open.focus(); return }
  const area = screen.getPrimaryDisplay().workAreaSize
  const w = new BrowserWindow({
    width: Math.min(1280, area.width),
    height: Math.min(800, area.height),
    title: 'Player screen',
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/screen.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: !app.isPackaged
    }
  })
  win = w
  const other = pickDisplay(screen.getAllDisplays(), screen.getPrimaryDisplay().id)
  if (other) w.setBounds(other)
  else w.center()
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  w.webContents.on('will-navigate', (e) => e.preventDefault())
  w.webContents.on('did-finish-load', () => { try { refreshScreen() } catch { /* the role changed: the screen stays blank */ } })
  w.on('page-title-updated', (e) => e.preventDefault()) // keep 'Player screen'
  w.once('ready-to-show', () => { w.show(); if (other) w.setFullScreen(true) })
  w.on('closed', () => { if (win === w) win = null; tell(false) })
  if (process.env.ELECTRON_RENDERER_URL) void w.loadURL(`${process.env.ELECTRON_RENDERER_URL}/screen.html`)
  else void w.loadFile(join(__dirname, '../renderer/screen.html'))
  tell(true)
}
