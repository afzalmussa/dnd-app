// Electron main process: opens the window and answers the UI's requests
// for file access (see src/shared/api.ts for the list).

import { app, BrowserWindow, dialog, ipcMain, net, protocol } from 'electron'
import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { extname } from 'node:path'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { renderPdf, sendToFolder } from './pdf'
import { fileNameFor } from '../shared/character'
import type { CharacterFile } from '../shared/schema/character'
import {
  deleteCharacter,
  importCharacterFrom,
  listCharacters,
  loadCharacter,
  saveCharacter,
  writeCharacterFile
} from './characterFiles'
import { getClassData, getEncounterXp, listBackgrounds, listBeasts, listConditions, listFeats, listInfusions, listItems, listSpecies, listSpells, mergedContent } from './dataPack'
import { deleteUserEntry, saveUserEntry, type ContentKind } from './userContent'
import { advanceCampaign, getCampaign, listParty, setCampaign } from './party'
import { getDmPrep, saveDmPrep } from './dmPrep'
import { importImage, mapImageFolder, serveMapImage } from './mapImages'
import { closeScreen, onScreenStatus, openScreen, refreshScreen, screenOpen, setInitiative, toggleScreenFullScreen } from './playerScreen'
import type { DmPrep } from '../shared/rules/dmPrep'
import { activeCampaignId, createCampaign, deleteCampaign, getSaveFolder, loadSettings, renameCampaign, saveSettings, switchCampaign } from './settings'
import { APP_NAME, PLAYER_EDITION } from './edition'
import { backupIfDue, runBackup } from './backup'
import { listMusic, listSounds, safeAudioPath, youtubeTitle } from './audio'
import type { Campaign, FolderKey, MusicControl } from '../shared/api'
import { musicControl, musicState, openYoutubeSignIn, playMusic, stopMusic } from './music'
import * as wiki from './wikiFiles'
import { publish } from './wikiPublish'
import { createLiveClient } from './live/client'
import * as live from './live/host'

// Both apps were called DnD Character Manager before they were renamed; keep using the old data folders so nothing is lost.
let mainWindow: BrowserWindow | null = null
// Live table messages go to the main window only, never to a popped-out wiki.
const toWindow = (channel: string, data: unknown) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, data) }
const liveClient = createLiveClient((e) => toWindow('liveEvent', e))
live.onLiveStatus((status) => toWindow('liveStatus', status))
live.onLivePlayerMove((m) => toWindow('livePlayerMove', m))
// Leaves any table before another campaign's files are in play.
const leaveLive = () => Promise.all([live.liveStop(), liveClient.leave()])
onScreenStatus((open) => toWindow('screenStatus', open))
// The player screen shows one campaign, for a DM: it closes when either changes, and with the main window.
const dropScreen = () => { try { closeScreen() } catch { /* nothing may stop the app closing */ } }

if (!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', join(app.getPath('appData'), PLAYER_EDITION ? 'DnD Character Manager Players' : 'DnD Character Manager'))

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1500,
    height: 950,
    minWidth: 1200,
    minHeight: 700,
    title: APP_NAME,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      // The page gets no direct Node.js access; it can only call the
      // functions the preload script exposes.
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  window.on('closed', stopMusic) // the hidden music window must not keep the app running
  window.on('closed', dropScreen) // nor the player screen

  // The only extra window the app opens is the popped-out wiki, which is a
  // blank window the page draws into. Any other new-window request is refused.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url === 'about:blank' || url === '') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          title: APP_NAME,
          autoHideMenuBar: true,
          backgroundColor: '#110d0e',
          minWidth: 320,
          minHeight: 200
        }
      }
    }
    return { action: 'deny' }
  })

  // In development electron-vite serves the UI with live reload; in a build
  // it is a plain HTML file next to this script.
  if (process.env.ELECTRON_RENDERER_URL) {
    window.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    window.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return window
}

function registerHandlers(): void {
  ipcMain.handle('getSettings', () => loadSettings())
  ipcMain.handle('chooseFolder', async (event, which: FolderKey) => {
    const parent = BrowserWindow.fromWebContents(event.sender)
    const options = { properties: ['openDirectory' as const, 'createDirectory' as const], title: 'Choose a folder' }
    const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    const change: Record<string, string> = { [which]: result.filePaths[0] }
    // The DM view follows the save folder until the DM picks a different one.
    if (which === 'saveFolder' && loadSettings().dmFolder === loadSettings().saveFolder) change.dmFolder = result.filePaths[0]
    const saved = saveSettings(change)
    if (which === 'notesFolder' || which === 'partyWikiFolder' || which === 'privateFolder') {
      if (mainWindow) wiki.startWatching(mainWindow)
    }
    return saved
  })
  ipcMain.handle('setRole', async (_e, role: 'player' | 'dm') => {
    if (PLAYER_EDITION || role !== 'dm') dropScreen() // while still the DM, who may close it
    const settings = saveSettings({ role: PLAYER_EDITION ? 'player' : role })
    if (settings.role !== 'dm') await live.liveStop() // only a DM hosts the table
    return settings
  })
  ipcMain.handle('getCampaign', () => getCampaign())
  ipcMain.handle('setCampaign', (_e, change: Partial<Campaign>) => setCampaign(change))
  ipcMain.handle('advanceCampaign', (_e, by: number) => advanceCampaign(by))
  ipcMain.handle('listParty', () => listParty())
  // The window names the campaign it opened with, so one campaign's prep is never read into or saved over another's.
  const sameCampaign = (id: string) => { if (id !== activeCampaignId()) throw new Error('The campaign has changed.') }
  ipcMain.handle('getDmPrep', (_e, campaign: string) => { sameCampaign(campaign); return getDmPrep() })
  ipcMain.handle('saveDmPrep', (_e, campaign: string, prep: DmPrep) => { sameCampaign(campaign); saveDmPrep(prep); live.liveChanged(); try { if (screenOpen()) refreshScreen() } catch { /* the prep is saved; the screen shows the old view */ } })
  ipcMain.handle('screenOpen', () => openScreen())
  ipcMain.handle('screenClose', () => closeScreen())
  ipcMain.handle('screenIsOpen', () => screenOpen())
  ipcMain.on('screenFullScreen', (event) => toggleScreenFullScreen(event.sender))
  ipcMain.handle('screenInitiative', (_e, input: unknown) => setInitiative(input))
  ipcMain.handle('importMapImage', async (event, campaign: string) => {
    if (PLAYER_EDITION) throw new Error('Maps are for the DM.')
    sameCampaign(campaign)
    const parent = BrowserWindow.fromWebContents(event.sender)
    const options = { title: 'Choose a map picture', properties: ['openFile' as const], filters: [{ name: 'Pictures (PNG, JPEG, WebP)', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] }
    const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    return importImage(result.filePaths[0], mapImageFolder()) // only the hash name goes back, never the DM's path
  })
  ipcMain.handle('wikiPublish', (_e, scope: 'all' | 'page', path?: string) => publish(scope, path))
  ipcMain.handle('setPlayerFolder', async (event, player: string) => {
    if (loadSettings().role !== 'dm') throw new Error('Only the DM sets player folders.')
    const parent = BrowserWindow.fromWebContents(event.sender)
    const options = { properties: ['openDirectory' as const, 'createDirectory' as const], title: `Private folder for ${player}` }
    const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    return saveSettings({ playerFolders: { ...loadSettings().playerFolders, [player]: result.filePaths[0] } })
  })
  ipcMain.handle('removePlayerFolder', (_e, player: string) => {
    const folders = { ...loadSettings().playerFolders }
    delete folders[player]
    return saveSettings({ playerFolders: folders })
  })
  ipcMain.handle('wikiTree', (_e, area) => wiki.listTree(area))
  ipcMain.handle('wikiRead', (_e, area, path) => wiki.readPage(area, path))
  ipcMain.handle('wikiWrite', (_e, area, path, content, expected, overwrite) => wiki.writePage(area, path, content, expected, overwrite))
  ipcMain.handle('wikiSaveCopy', (_e, area, path, content) => wiki.saveCopy(area, path, content))
  ipcMain.handle('wikiCreatePage', (_e, area, path, content) => wiki.createPage(area, path, content))
  ipcMain.handle('wikiCreateFolder', (_e, area, path) => wiki.createFolder(area, path))
  ipcMain.handle('wikiRename', (_e, area, path, newPath) => wiki.renamePage(area, path, newPath))
  ipcMain.handle('wikiTrash', (_e, area, path) => wiki.trashPage(area, path))
  ipcMain.handle('wikiCopy', (_e, area, path) => wiki.copyEntry(area, path))
  ipcMain.handle('wikiMove', (_e, area, path, newPath) => wiki.moveEntry(area, path, newPath))
  ipcMain.handle('wikiReveal', (_e, area, path) => wiki.revealEntry(area, path))
  ipcMain.handle('wikiOpenExternal', (_e, area, path) => wiki.openEntry(area, path))
  ipcMain.handle('wikiFullPath', (_e, area, path) => wiki.fullPath(area, path))
  ipcMain.handle('wikiPages', (_e, area) => wiki.allPagesWithText(area))
  ipcMain.handle('listMonsters', () => mergedContent('monster'))
  ipcMain.handle('getEncounterXp', () => getEncounterXp())
  ipcMain.handle('runBackup', () => runBackup())
  ipcMain.handle('musicPlay', (_e, url: string, volume: number) => playMusic(url, volume))
  ipcMain.handle('musicState', () => musicState())
  ipcMain.handle('youtubeSignIn', () => openYoutubeSignIn())
  ipcMain.handle('listMusic', () => listMusic())
  ipcMain.handle('addMusicFolder', async (event, name: string) => {
    if (PLAYER_EDITION) return null
    const parent = BrowserWindow.fromWebContents(event.sender)
    const options = { properties: ['openDirectory' as const], title: `Choose the ${name} music folder` }
    const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    return saveSettings({ musicFolders: [...loadSettings().musicFolders, { name: name.trim() || 'Music', folder: result.filePaths[0] }] })
  })
  ipcMain.handle('removeMusicFolder', (_e, index: number) => saveSettings({ musicFolders: loadSettings().musicFolders.filter((_, i) => i !== index) }))
  ipcMain.handle('musicControl', (_e, control: MusicControl) => musicControl(control))
  ipcMain.on('campaignId', (event) => { event.returnValue = activeCampaignId() })
  // A different campaign means different folders: the window is reloaded by the screen, and the wiki watchers follow the new folders.
  const changedCampaign = (settings: ReturnType<typeof loadSettings>) => {
    if (mainWindow) wiki.startWatching(mainWindow)
    return settings
  }
  ipcMain.handle('createCampaign', async (_e, name: string) => { dropScreen(); await leaveLive(); return changedCampaign(createCampaign(name)) })
  ipcMain.handle('switchCampaign', async (_e, id: string) => { dropScreen(); await leaveLive(); return changedCampaign(switchCampaign(id)) })
  ipcMain.handle('renameCampaign', (_e, id: string, name: string) => renameCampaign(id, name))
  ipcMain.handle('deleteCampaign', async (_e, id: string) => { dropScreen(); await leaveLive(); return changedCampaign(deleteCampaign(id)) })
  ipcMain.handle('listSounds', () => listSounds())
  ipcMain.handle('youtubeTitle', (_e, url: string) => youtubeTitle(url))
  ipcMain.handle('listItems', () => listItems())
  ipcMain.handle('listContent', (_e, kind: ContentKind) => mergedContent(kind))
  ipcMain.handle('saveContent', (_e, kind: ContentKind, entry: { id: string }) => saveUserEntry(kind, entry))
  ipcMain.handle('deleteContent', (_e, kind: ContentKind, id: string) => deleteUserEntry(kind, id))
  ipcMain.handle('listFeats', () => listFeats())
  ipcMain.handle('listSpecies', () => listSpecies())
  ipcMain.handle('listBackgrounds', () => listBackgrounds())
  ipcMain.handle('listInfusions', () => listInfusions())
  ipcMain.handle('listConditions', () => listConditions())
  ipcMain.handle('listBeasts', () => listBeasts())
  ipcMain.handle('getClassData', () => getClassData())
  ipcMain.handle('listSpells', () => listSpells())
  ipcMain.handle('getSaveFolder', () => getSaveFolder())
  ipcMain.handle('listCharacters', () => listCharacters())
  ipcMain.handle('loadCharacter', (_event, fileName: string) => {
    const result = loadCharacter(fileName)
    if (result.ok) liveClient.loaded(result.character) // the sheet on disk is now the newest saved one
    return result
  })
  ipcMain.handle('saveCharacter', (_event, character: CharacterFile, previous: string | null) => {
    const fileName = saveCharacter(character, previous)
    liveClient.saved(character) // only now may the gifts this sheet holds be acknowledged
    return fileName
  })
  ipcMain.handle('deleteCharacter', (_event, fileName: string) => deleteCharacter(fileName))

  ipcMain.handle('exportCharacter', async (event, character: CharacterFile) => {
    const window = BrowserWindow.fromWebContents(event.sender)!
    const result = await dialog.showSaveDialog(window, {
      title: 'Export character',
      defaultPath: fileNameFor(character),
      filters: [{ name: 'Character file', extensions: ['json'] }]
    })
    if (result.canceled || !result.filePath) return null
    writeCharacterFile(result.filePath, character)
    return result.filePath
  })

  ipcMain.handle('exportPdf', async (event, character: CharacterFile) => {
    const window = BrowserWindow.fromWebContents(event.sender)!
    const result = await dialog.showSaveDialog(window, {
      title: 'Export sheet as PDF',
      defaultPath: fileNameFor(character).replace(/\.json$/, '.pdf'),
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    })
    if (result.canceled || !result.filePath) return null
    writeFileSync(result.filePath, await renderPdf(character))
    return result.filePath
  })

  ipcMain.handle('sendToDm', async (event, character: CharacterFile) => {
    let folder = loadSettings().sendFolder
    if (!folder || !existsSync(folder)) {
      const window = BrowserWindow.fromWebContents(event.sender)!
      const result = await dialog.showOpenDialog(window, { title: 'Choose the folder shared with your DM', properties: ['openDirectory', 'createDirectory'] })
      if (result.canceled || result.filePaths.length === 0) return null
      folder = saveSettings({ sendFolder: result.filePaths[0] }).sendFolder
    }
    return sendToFolder(folder, character)
  })

  ipcMain.handle('importCharacter', async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)!
    const result = await dialog.showOpenDialog(window, {
      title: 'Import character',
      properties: ['openFile'],
      filters: [{ name: 'Character file or PDF sheet', extensions: ['json', 'pdf'] }]
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return importCharacterFrom(result.filePaths[0])
  })

  ipcMain.handle('liveStart', () => live.liveStart())
  ipcMain.handle('liveStop', () => { live.dmOnly(); return live.liveStop() })
  ipcMain.handle('liveNewCode', () => live.liveNewCode())
  ipcMain.handle('liveKick', (_e, characterId: unknown) => live.liveKick(characterId))
  ipcMain.handle('liveStashAdd', (_e, add: unknown) => live.liveStashAdd(add))
  ipcMain.handle('liveStashRemove', (_e, stashItemId: unknown) => live.liveStashRemove(stashItemId))
  ipcMain.handle('liveSplit', (_e, characterIds: unknown) => live.liveSplit(characterIds))
  ipcMain.handle('liveSend', (_e, characterId: unknown, content: unknown) => live.liveSend(characterId, content))
  ipcMain.handle('liveForget', (_e, giftId: unknown) => live.liveForget(giftId))
  ipcMain.handle('liveStatus', () => live.liveStatus())
  ipcMain.handle('livePicture', (_e, key: unknown, bytes: unknown) => live.livePicture(key, bytes))
  // The client checks each argument's type itself.
  ipcMain.handle('liveJoin', (_e, address: string, code: string, characterId: string) => liveClient.join(address, code, characterId))
  ipcMain.handle('liveLeave', () => liveClient.leave())
  ipcMain.handle('liveClaim', (_e, stashItemId: string) => liveClient.claim(stashItemId))
  ipcMain.handle('liveMove', (_e, tokenId: string, col: number, row: number) => liveClient.move(tokenId, col, row))
}

// Images in wiki pages load through wiki-file://<area>/<path>. Only image files inside the two wiki
// folders are served; the screen's Content Security Policy allows this scheme for images only.
protocol.registerSchemesAsPrivileged([
  { scheme: 'wiki-file', privileges: { standard: true, secure: true, supportFetchAPI: true } },
  { scheme: 'audio-file', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
  { scheme: 'map-image', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }
])
const IMAGE_TYPES = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp'])

app.whenReady().then(() => {
  protocol.handle('wiki-file', (request) => {
    try {
      const url = new URL(request.url)
      const area = url.hostname === 'party' ? 'party' : url.hostname === 'notes' ? 'notes' : null
      const relative = decodeURIComponent(url.pathname.slice(1))
      if (!area || !IMAGE_TYPES.has(extname(relative).toLowerCase())) return new Response('Not allowed', { status: 403 })
      let file = wiki.safePath(area, relative)
      if (!existsSync(file)) file = wiki.findAttachment(area, relative) ?? file // Obsidian-style: found by name anywhere in the folder
      return net.fetch(pathToFileURL(file).toString())
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
  // Sounds from the DM's sound folder (audio files only).
  protocol.handle('audio-file', (request) => {
    try {
      if (PLAYER_EDITION) return new Response('Not allowed', { status: 403 })
      const url = new URL(request.url)
      const relative = decodeURIComponent(url.pathname.slice(1))
      return net.fetch(pathToFileURL(safeAudioPath(url.hostname, relative)).toString(), { headers: request.headers })
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
  // Map and handout pictures: map-image://img/<sha256>.<type>, from the active campaign's folder only. It is
  // registered on the default session, which only the app's own pages use (YouTube windows have their own).
  protocol.handle('map-image', (request) => (PLAYER_EDITION ? new Response('Not allowed', { status: 403 }) : serveMapImage(request.url, mapImageFolder())))
  registerHandlers()
  const window = createWindow()
  void backupIfDue() // after the window exists, so a slow or failing backup never holds up the start
  mainWindow = window
  wiki.startWatching(window)
})

app.on('window-all-closed', () => app.quit())

// Players are told the table closed (and the DM that a player left) before the app goes.
let leftLive = false
app.on('before-quit', (event) => {
  if (leftLive) return
  event.preventDefault()
  leftLive = true
  const deadline = new Promise((resolve) => setTimeout(resolve, 3_000)) // a stuck network never keeps the app open
  void Promise.race([leaveLive(), deadline]).catch(() => null).finally(() => app.quit())
})
