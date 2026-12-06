// The app window: toolbar, the open character and autosave.

import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createBlankCharacter } from '../../shared/character'
import { APP_NAME, PLAYER_EDITION } from './edition'

// The DM's screens are loaded only in the DM build. In the players' build this is decided at build time,
// so their code is not in the players' app at all.
const SoundboardTab = PLAYER_EDITION ? () => null : lazy(() => import('./dm/SoundboardTab').then((m) => ({ default: m.SoundboardTab })))
const EncountersTab = PLAYER_EDITION ? (_: { onShowWiki: () => void }) => null : lazy(() => import('./dm/EncountersTab').then((m) => ({ default: m.EncountersTab })))
const PartyView = PLAYER_EDITION ? (_: { onClose: () => void }) => null : lazy(() => import('./dm/PartyView').then((m) => ({ default: m.PartyView })))
import { saveWikiNow, WikiView } from './wiki/WikiView'
import { ContentEditor } from './editor/ContentEditor'
import { SettingsDialog } from './settings/SettingsDialog'
import type { CharacterFile } from '../../shared/schema/character'
import { CharacterPicker } from './CharacterPicker'
import { CreatorWizard } from './creator/CreatorWizard'
import { PopoutWindow } from './PopoutWindow'
import { SearchDialog } from './SearchDialog'
import { LiveSync } from './LiveSync'
import { Sheet } from './sheet/Sheet'
import { SheetContext, type SheetContextValue } from './SheetContext'
import { campaignKey } from './storedState'

type SaveStatus = 'saved' | 'saving' | 'unsaved' | { error: string }

const AUTOSAVE_DELAY_MS = 500

export default function App() {
  const [character, setCharacter] = useState<CharacterFile | null>(null)
  const [fileName, setFileName] = useState<string | null>(null)
  const [showPicker, setShowPicker] = useState(PLAYER_EDITION) // the DM's app never asks for a character at start-up
  const [editing, setEditing] = useState(false)
  const [creating, setCreating] = useState(false)
  const [levelTarget, setLevelTarget] = useState<number>() // a new character's starting level, while it is being levelled up to it
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved')
  const [showEditor, setShowEditor] = useState(false)
  const [showParty, setShowParty] = useState(false)
  const [showEncounters, setShowEncounters] = useState(false)
  const [showSound, setShowSound] = useState(false)
  const [wikiPopped, setWikiPopped] = useState(false) // the wiki is in its own window
  const [role, setRole] = useState<'player' | 'dm'>('player')
  const [campaigns, setCampaigns] = useState<{ id: string; name: string }[]>([])
  const [activeCampaign, setActiveCampaign] = useState('')
  const refreshRole = () => { void window.api.getSettings().then((s) => { setRole(s.role); setCampaigns(s.campaigns); setActiveCampaign(s.activeCampaign) }) }
  useEffect(refreshRole, [])
  useEffect(() => { document.title = APP_NAME }, [])
  const [showWiki, setShowWiki] = useState(false)
  // The DM opens straight to the screen they used last (the Wiki the first time), with no character to pick.
  // The party's sheets are read from the DM folder, and the encounter is remembered, so the session carries on where it stopped.
  const [startScreen] = useState(() => { try { return localStorage.getItem(campaignKey('dm.lastScreen')) ?? 'wiki' } catch { return 'wiki' } })
  const started = useRef(false)
  useEffect(() => {
    void window.api.getSettings().then((s) => {
      if (s.role === 'dm' && !PLAYER_EDITION) {
        setShowWiki(startScreen === 'wiki')
        setShowEncounters(startScreen === 'encounters')
        setShowSound(startScreen === 'sound')
      }
      started.current = true
    })
  }, [])
  const [showSettings, setShowSettings] = useState(false)
  const [showSearch, setShowSearch] = useState(false)
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setShowSearch(true) }
      else if (e.key === 'Escape') setShowSearch(false)
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [])
  useEffect(() => {
    if (!started.current || role !== 'dm' || PLAYER_EDITION) return
    try { localStorage.setItem(campaignKey('dm.lastScreen'), showSound ? 'sound' : showEncounters ? 'encounters' : showWiki ? 'wiki' : 'sheet') } catch { /* not remembered */ }
  }, [showWiki, showEncounters, showSound, role])
  const [message, setMessage] = useState<string | null>(null)
  // Changes since the last save. A ref, not state, because changing it should
  // not redraw the screen; it only tells the autosave whether to run.
  const dirty = useRef(false)
  const fileNameRef = useRef<string | null>(null)
  fileNameRef.current = fileName

  // Autosave: wait until there has been no change for half a second, then save.
  useEffect(() => {
    if (!character || !dirty.current) return
    setSaveStatus('unsaved')
    const timer = setTimeout(async () => {
      setSaveStatus('saving')
      try {
        const saved = await window.api.saveCharacter(character, fileNameRef.current)
        dirty.current = false
        setFileName(saved)
        setSaveStatus('saved')
      } catch (error) {
        setSaveStatus({ error: (error as Error).message })
      }
    }, AUTOSAVE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [character])

  function update(change: (draft: CharacterFile) => void) {
    setCharacter((previous) => {
      if (!previous) return previous
      const draft = structuredClone(previous)
      change(draft)
      return draft
    })
    dirty.current = true
  }

  async function open(name: string) {
    const result = await window.api.loadCharacter(name)
    if (!result.ok) {
      setMessage(`Could not open ${name}: ${result.error}`)
      return
    }
    dirty.current = false
    setLevelTarget(undefined)
    setCharacter(result.character)
    setFileName(name)
    setSaveStatus('saved')
    setShowPicker(false)
    setEditing(false)
  }

  function createNew(character = createBlankCharacter(), edit = true) {
    dirty.current = true // save straight away so it appears in the list
    setLevelTarget(undefined)
    // A new character is shown on the sheet, whichever screen it was made from.
    setShowWiki(false)
    setShowEncounters(false)
    setShowSound(false)
    setCharacter(character)
    setFileName(null)
    setShowPicker(false)
    setEditing(edit)
  }

  function created(character: CharacterFile, targetLevel: number) {
    setCreating(false)
    createNew(character, false)
    if (targetLevel > 1) setLevelTarget(targetLevel)
  }

  // Import and Export open Windows file dialogs through the main process.
  // Any failure is shown in the message bar rather than failing silently.
  async function importFile() {
    try {
      const result = await window.api.importCharacter()
      if (!result) return // dialog cancelled
      if ('error' in result) {
        setMessage(`Import failed: ${result.error}`)
        return
      }
      await open(result.fileName)
      setMessage(
        result.copied
          ? 'That character is already in your folder, so it was imported as a separate copy with "(copy)" after its name.'
          : `Imported ${result.fileName}.`
      )
    } catch (error) {
      setMessage(`Import failed: ${(error as Error).message}`)
    }
  }

  async function exportFile() {
    if (!character) return
    try {
      const path = await window.api.exportCharacter(character)
      if (path) setMessage(`Exported to ${path}`)
    } catch (error) {
      setMessage(`Export failed: ${(error as Error).message}`)
    }
  }

  const context: SheetContextValue | null = character && { character, update, editing }

  return (
    <div className="app">
      {wikiPopped && (
        <PopoutWindow name="wiki" title="Wiki" size="width=1100,height=800" onClose={() => setWikiPopped(false)}>
          <WikiView onClose={() => setWikiPopped(false)} />
        </PopoutWindow>
      )}
      {character && <LiveSync character={character} update={update} />}
      {showEditor && <ContentEditor onClose={() => setShowEditor(false)} />}
      {showParty && !PLAYER_EDITION && <Suspense fallback={null}><PartyView onClose={() => setShowParty(false)} /></Suspense>}
      {showSettings && <SettingsDialog onClose={() => setShowSettings(false)} onChanged={refreshRole} />}
      <header className="toolbar">
        <strong className="app-name">{APP_NAME}</strong>
        {campaigns.length > 1 && (
          <select className="campaign-select" value={activeCampaign} title="Switch campaign" onChange={(e) => { const id = e.target.value; void saveWikiNow().then(() => (PLAYER_EDITION ? undefined : import('./dm/prepStore').then((m) => m.savePrepNow()))).then(() => window.api.switchCampaign(id)).then(() => window.location.reload()) }}>
            {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
        <button onClick={() => setShowPicker(true)}>Characters</button>
        <button onClick={exportFile} disabled={!character}>Export</button>
        <button onClick={importFile}>Import</button>
        <button onClick={() => setShowSearch(true)} title="Look up spells, items, feats, features and conditions (Ctrl+K)">Search</button>
        <button className={showWiki || wikiPopped ? 'active' : ''} onClick={() => { if (wikiPopped) setWikiPopped(false); else setShowWiki(!showWiki); setShowEncounters(false); setShowSound(false) }} title="Your story notes and the party wiki">Wiki</button>
        {role === 'dm' && !PLAYER_EDITION && <button className={showEncounters ? 'active' : ''} onClick={() => { setShowEncounters(!showEncounters); setShowWiki(false); setShowSound(false) }} title="The party's health and the enemies in the fight">Encounters</button>}
        {role === 'dm' && !PLAYER_EDITION && <button className={showSound ? 'active' : ''} onClick={() => { setShowSound(!showSound); setShowWiki(false); setShowEncounters(false) }} title="Sound effects, ambience and music">Sound</button>}
        {role === 'dm' && !PLAYER_EDITION && <button onClick={() => setShowParty(true)} title="All party sheets at a glance (read-only)">DM view</button>}
        <button onClick={() => setShowSettings(true)}>Settings</button>
        <button onClick={() => setShowEditor(true)} title="Correct imported entries or add your own spells, feats, items and more">Content editor</button>
        <button className={editing ? 'active' : ''} disabled={!character} onClick={() => setEditing(!editing)}>
          {editing ? 'Done editing' : 'Edit sheet'}
        </button>
        <span className="save-status">
          {character &&
            (typeof saveStatus === 'object'
              ? <span className="warning">Save failed: {saveStatus.error}</span>
              : saveStatus === 'saved' ? 'All changes saved' : 'Saving…')}
        </span>
      </header>

      {message && (
        <div className="message" role="status">
          {message}
          <button className="small" onClick={() => setMessage(null)}>Dismiss</button>
        </div>
      )}

      {showSound && role === 'dm' && !PLAYER_EDITION ? <Suspense fallback={null}><SoundboardTab /></Suspense> : showEncounters && role === 'dm' && !PLAYER_EDITION ? <Suspense fallback={null}><EncountersTab onShowWiki={() => { if (!wikiPopped) { setShowWiki(true); setShowEncounters(false); setShowSound(false) } }} /></Suspense> : showWiki ? <WikiView onClose={() => setShowWiki(false)} onPopOut={() => { setShowWiki(false); setWikiPopped(true) }} /> : (
      <div className="workspace">
        <main className="main">
          {context ? (
            <SheetContext.Provider value={context}>
              <Sheet levelTarget={levelTarget} onLevelRunEnd={() => setLevelTarget(undefined)} />
            </SheetContext.Provider>
          ) : (
            !showPicker && <p className="muted">No character open.</p>
          )}
        </main>
      </div>
      )}

      {showSearch && <SearchDialog onClose={() => setShowSearch(false)} />}

      {creating && <CreatorWizard onCancel={() => { setCreating(false); setShowPicker(true) }} onDone={created} />}

      {showPicker && (
        <CharacterPicker
          currentFileName={fileName}
          onOpen={open}
          onNew={() => { setShowPicker(false); setCreating(true) }}
          onBlank={() => createNew()}
          onImport={importFile}
          onClose={character || !PLAYER_EDITION ? () => setShowPicker(false) : undefined}
        />
      )}
    </div>
  )
}
