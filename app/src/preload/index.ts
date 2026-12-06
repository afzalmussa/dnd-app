// The bridge between the UI and the main process. It exposes exactly the
// functions listed in src/shared/api.ts as `window.api`, and nothing else.

import { contextBridge, ipcRenderer } from 'electron'
import type { AppApi, LiveClientEvent, LiveStatus } from '../shared/api'

const campaignId = ipcRenderer.sendSync('campaignId') as string

const api: AppApi = {
  listMonsters: () => ipcRenderer.invoke('listMonsters'),
  runBackup: () => ipcRenderer.invoke('runBackup'),
  musicPlay: (url, volume) => ipcRenderer.invoke('musicPlay', url, volume),
  youtubeSignIn: () => ipcRenderer.invoke('youtubeSignIn'),
  listMusic: () => ipcRenderer.invoke('listMusic'),
  addMusicFolder: (name) => ipcRenderer.invoke('addMusicFolder', name),
  removeMusicFolder: (index) => ipcRenderer.invoke('removeMusicFolder', index),
  musicState: () => ipcRenderer.invoke('musicState'),
  musicControl: (control) => ipcRenderer.invoke('musicControl', control),
  campaignId,
  createCampaign: (name) => ipcRenderer.invoke('createCampaign', name),
  switchCampaign: (id) => ipcRenderer.invoke('switchCampaign', id),
  renameCampaign: (id, name) => ipcRenderer.invoke('renameCampaign', id, name),
  deleteCampaign: (id) => ipcRenderer.invoke('deleteCampaign', id),
  listSounds: () => ipcRenderer.invoke('listSounds'),
  youtubeTitle: (url) => ipcRenderer.invoke('youtubeTitle', url),
  wikiPublish: (scope, path) => ipcRenderer.invoke('wikiPublish', scope, path),
  setPlayerFolder: (player) => ipcRenderer.invoke('setPlayerFolder', player),
  removePlayerFolder: (player) => ipcRenderer.invoke('removePlayerFolder', player),
  wikiTree: (area) => ipcRenderer.invoke('wikiTree', area),
  wikiRead: (area, path) => ipcRenderer.invoke('wikiRead', area, path),
  wikiWrite: (area, path, content, expected, overwrite) => ipcRenderer.invoke('wikiWrite', area, path, content, expected, overwrite),
  wikiSaveCopy: (area, path, content) => ipcRenderer.invoke('wikiSaveCopy', area, path, content),
  wikiCreatePage: (area, path, content) => ipcRenderer.invoke('wikiCreatePage', area, path, content),
  wikiCreateFolder: (area, path) => ipcRenderer.invoke('wikiCreateFolder', area, path),
  wikiRename: (area, path, newPath) => ipcRenderer.invoke('wikiRename', area, path, newPath),
  wikiTrash: (area, path) => ipcRenderer.invoke('wikiTrash', area, path),
  wikiCopy: (area, path) => ipcRenderer.invoke('wikiCopy', area, path),
  wikiMove: (area, path, newPath) => ipcRenderer.invoke('wikiMove', area, path, newPath),
  wikiReveal: (area, path) => ipcRenderer.invoke('wikiReveal', area, path),
  wikiOpenExternal: (area, path) => ipcRenderer.invoke('wikiOpenExternal', area, path),
  wikiFullPath: (area, path) => ipcRenderer.invoke('wikiFullPath', area, path),
  wikiPages: (area) => ipcRenderer.invoke('wikiPages', area),
  onWikiChanged: (callback) => {
    const listener = (_event: unknown, area: 'notes' | 'party' | 'private') => callback(area)
    ipcRenderer.on('wikiChanged', listener)
    return () => ipcRenderer.removeListener('wikiChanged', listener)
  },
  getSettings: () => ipcRenderer.invoke('getSettings'),
  chooseFolder: (which) => ipcRenderer.invoke('chooseFolder', which),
  setRole: (role) => ipcRenderer.invoke('setRole', role),
  getCampaign: () => ipcRenderer.invoke('getCampaign'),
  setCampaign: (change) => ipcRenderer.invoke('setCampaign', change),
  advanceCampaign: (by) => ipcRenderer.invoke('advanceCampaign', by),
  listParty: () => ipcRenderer.invoke('listParty'),
  getDmPrep: () => ipcRenderer.invoke('getDmPrep', campaignId),
  saveDmPrep: (prep) => ipcRenderer.invoke('saveDmPrep', campaignId, prep),
  importMapImage: () => ipcRenderer.invoke('importMapImage', campaignId),
  screenOpen: () => ipcRenderer.invoke('screenOpen'),
  screenClose: () => ipcRenderer.invoke('screenClose'),
  screenIsOpen: () => ipcRenderer.invoke('screenIsOpen'),
  screenInitiative: (input) => ipcRenderer.invoke('screenInitiative', input),
  onScreenStatus: (callback) => {
    const listener = (_event: unknown, open: boolean) => callback(open)
    ipcRenderer.on('screenStatus', listener)
    return () => ipcRenderer.removeListener('screenStatus', listener)
  },
  getEncounterXp: () => ipcRenderer.invoke('getEncounterXp'),
  listContent: (kind) => ipcRenderer.invoke('listContent', kind),
  saveContent: (kind, entry) => ipcRenderer.invoke('saveContent', kind, entry),
  deleteContent: (kind, id) => ipcRenderer.invoke('deleteContent', kind, id),
  listFeats: () => ipcRenderer.invoke('listFeats'),
  listSpecies: () => ipcRenderer.invoke('listSpecies'),
  listBackgrounds: () => ipcRenderer.invoke('listBackgrounds'),
  listInfusions: () => ipcRenderer.invoke('listInfusions'),
  listConditions: () => ipcRenderer.invoke('listConditions'),
  listBeasts: () => ipcRenderer.invoke('listBeasts'),
  getClassData: () => ipcRenderer.invoke('getClassData'),
  listSpells: () => ipcRenderer.invoke('listSpells'),
  listItems: () => ipcRenderer.invoke('listItems'),
  getSaveFolder: () => ipcRenderer.invoke('getSaveFolder'),
  listCharacters: () => ipcRenderer.invoke('listCharacters'),
  loadCharacter: (fileName) => ipcRenderer.invoke('loadCharacter', fileName),
  saveCharacter: (character, previousFileName) => ipcRenderer.invoke('saveCharacter', character, previousFileName),
  deleteCharacter: (fileName) => ipcRenderer.invoke('deleteCharacter', fileName),
  exportCharacter: (character) => ipcRenderer.invoke('exportCharacter', character),
  exportPdf: (character) => ipcRenderer.invoke('exportPdf', character),
  sendToDm: (character) => ipcRenderer.invoke('sendToDm', character),
  importCharacter: () => ipcRenderer.invoke('importCharacter'),
  liveStart: () => ipcRenderer.invoke('liveStart'),
  liveStop: () => ipcRenderer.invoke('liveStop'),
  liveNewCode: () => ipcRenderer.invoke('liveNewCode'),
  liveKick: (characterId) => ipcRenderer.invoke('liveKick', characterId),
  liveStashAdd: (add) => ipcRenderer.invoke('liveStashAdd', add),
  liveStashRemove: (stashItemId) => ipcRenderer.invoke('liveStashRemove', stashItemId),
  liveSplit: (characterIds) => ipcRenderer.invoke('liveSplit', characterIds),
  liveSend: (characterId, content) => ipcRenderer.invoke('liveSend', characterId, content),
  liveForget: (giftId) => ipcRenderer.invoke('liveForget', giftId),
  liveStatus: () => ipcRenderer.invoke('liveStatus'),
  livePicture: (key, bytes) => ipcRenderer.invoke('livePicture', key, bytes),
  onLivePlayerMove: (callback) => {
    const listener = (_event: unknown, m: { characterId: string; tokenId: string; col: number; row: number }) => callback(m)
    ipcRenderer.on('livePlayerMove', listener)
    return () => ipcRenderer.removeListener('livePlayerMove', listener)
  },
  onLiveStatus: (callback) => {
    const listener = (_event: unknown, status: LiveStatus) => callback(status)
    ipcRenderer.on('liveStatus', listener)
    return () => ipcRenderer.removeListener('liveStatus', listener)
  },
  liveJoin: (address, code, characterId) => ipcRenderer.invoke('liveJoin', address, code, characterId),
  liveLeave: () => ipcRenderer.invoke('liveLeave'),
  liveClaim: (stashItemId) => ipcRenderer.invoke('liveClaim', stashItemId),
  liveMove: (tokenId, col, row) => ipcRenderer.invoke('liveMove', tokenId, col, row),
  onLiveEvent: (callback) => {
    const listener = (_event: unknown, event: LiveClientEvent) => callback(event)
    ipcRenderer.on('liveEvent', listener)
    return () => ipcRenderer.removeListener('liveEvent', listener)
  }
}

contextBridge.exposeInMainWorld('api', api)
