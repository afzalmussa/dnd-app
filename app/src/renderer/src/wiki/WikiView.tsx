// The story wiki: My Notes (private) and the Party Wiki (shared), plain Markdown files.
// Left: folders and search. Centre: tabs and the page (read or edit). Right: properties and "linked from".
// The tabs, open folders, search and scroll positions are remembered per campaign, so the wiki comes back
// as it was left after another screen, a pop-out or a restart.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { WikiArea, WikiTreeNode } from '../../../shared/api'
import { backlinks, extractTags, folderNote, readProperties, splitFrontMatter } from '../../../shared/wiki/wiki'
import { extractShareBlocks, whatsappText, wrapAsSecret, wrapAsShare } from '../../../shared/wiki/publish'
import {
  addEmptyTab, closeTab, cycleTab, emptySession, moveTab, openIn, readSession, removedPath, renamedPath,
  type WikiSession, type WikiTab
} from '../../../shared/wiki/tabs'
import { campaignKey } from '../storedState'
import { decorate, renderPage, type PagesByArea } from './markdown'
import { WikiTabs } from './WikiTabs'

interface Conflict { theirs: string; modified: number; restored?: boolean } // restored: kept text from a failed save
// The text shown, with the page it belongs to: a save always goes to this page, whatever tab is shown by then.
interface Page { area: WikiArea; path: string; text: string; dirty: boolean; conflict: Conflict | null; failed?: string }
interface Ask { title: string; value: string; confirm: (value: string) => void; allowEmpty?: boolean }

function loadSession(): WikiSession {
  try {
    const raw = localStorage.getItem(campaignKey('wiki.session'))
    return raw === null ? emptySession() : readSession(JSON.parse(raw))
  } catch {
    return emptySession() // damaged: start empty
  }
}

const keyOf = (p: { area: WikiArea; path: string }): string => `${p.area}:${p.path}`

// Text that could be saved neither to its page nor as a copy (folder locked or gone) is kept on this PC
// until the page is opened again.
type Unsaved = { area: WikiArea; path: string; text: string }
const unsavedKey = () => campaignKey('wiki.unsaved')
function readUnsaved(): Unsaved[] {
  try { const v = JSON.parse(localStorage.getItem(unsavedKey()) ?? '[]'); return Array.isArray(v) ? v : [] } catch { return [] }
}
function keepUnsaved(p: Unsaved): boolean {
  try {
    localStorage.setItem(unsavedKey(), JSON.stringify([...readUnsaved().filter((u) => keyOf(u) !== keyOf(p)), { area: p.area, path: p.path, text: p.text }]))
    return true
  } catch { return false }
}
function takeUnsaved(area: WikiArea, path: string): string | null {
  const all = readUnsaved()
  const hit = all.find((u) => u.area === area && u.path === path && typeof u.text === 'string')
  if (hit) try { localStorage.setItem(unsavedKey(), JSON.stringify(all.filter((u) => u !== hit))) } catch { /* shown anyway */ }
  return hit ? hit.text : null
}
// Once that text is safely saved (to its page or a copy), it is no longer kept.
function dropUnsaved(p: Unsaved): void {
  const all = readUnsaved()
  const rest = all.filter((u) => !(keyOf(u) === keyOf(p) && u.text === p.text))
  if (rest.length !== all.length) try { localStorage.setItem(unsavedKey(), JSON.stringify(rest)) } catch { /* comes back once, harmlessly */ }
}
const reason = (e: unknown): string => (e as Error).message.replace(/^Error invoking remote method '\w+': (Error: )?/, '')

// Saves the wiki's unsaved text now, before the folders it writes to change (another campaign or folder).
let saveShown: (() => Promise<void>) | null = null
export const saveWikiNow = (): Promise<void> => saveShown?.() ?? Promise.resolve()

// Opens a page in a new wiki tab (a scene starting). A shown wiki (here or popped out) opens it at once, and
// switching tabs saves the page left, as a Ctrl+click does. Otherwise the tab is added to the remembered session,
// which the wiki reads when it is next shown; it saved its text when it closed. True when a wiki is shown.
let openShown: ((area: WikiArea, path: string) => void) | null = null
export function openInWiki(area: WikiArea, path: string): boolean {
  if (openShown) { openShown(area, path); return true }
  try { localStorage.setItem(campaignKey('wiki.session'), JSON.stringify(openIn(loadSession(), area, path, true))) } catch { /* not opened */ }
  return false
}
const isUnder = (p: { area: WikiArea; path: string }, area: WikiArea, path: string): boolean =>
  p.area === area && (p.path === path || p.path.startsWith(`${path}/`))
const setTab = (s: WikiSession, change: Partial<WikiTab>): WikiSession =>
  ({ ...s, tabs: s.tabs.map((t, i) => (i === s.active ? { ...t, ...change } : t)) })

const AREAS: { area: WikiArea; title: string; setting: 'notesFolder' | 'partyWikiFolder' | 'privateFolder' }[] = [
  { area: 'notes', title: 'My Notes', setting: 'notesFolder' },
  { area: 'party', title: 'Party Wiki', setting: 'partyWikiFolder' },
  { area: 'private', title: 'From the DM (just for me)', setting: 'privateFolder' }
]

const NO_TEXTS: Record<WikiArea, { path: string; text: string }[]> = { notes: [], party: [], private: [] } // not read yet

function flatten(nodes: WikiTreeNode[]): string[] {
  return nodes.flatMap((n) => (n.type === 'file' ? [n.path] : flatten(n.children ?? [])))
}

export function WikiView({ onClose, onPopOut }: { onClose: () => void; onPopOut?: () => void }) {
  const [trees, setTrees] = useState<Record<WikiArea, WikiTreeNode[] | null>>({ notes: null, party: null, private: null })
  const [texts, setTexts] = useState(NO_TEXTS)
  const [status, setStatus] = useState('')
  const [ask, setAsk] = useState<Ask | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; area: WikiArea; node: WikiTreeNode } | null>(null)
  const [moving, setMoving] = useState<{ area: WikiArea; node: WikiTreeNode; target: string } | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const readRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<HTMLTextAreaElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  const treeRef = useRef<HTMLElement>(null)
  const sideRef = useRef<HTMLElement>(null)
  // Key handlers go on the wiki's own document, which is the popped-out window's when it is popped out.
  const doc = (): Document => rootRef.current?.ownerDocument ?? document
  useEffect(() => {
    if (!menu) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(null) }
    const d = doc()
    d.addEventListener('keydown', esc)
    return () => d.removeEventListener('keydown', esc)
  }, [menu])
  const [role, setRole] = useState<'player' | 'dm'>('player')
  useEffect(() => { void window.api.getSettings().then((s) => setRole(s.role)) }, [])

  // ---- the remembered session --------------------------------------------------------------
  // sessionRef is always current; the state copy drives rendering. Scroll positions go only into
  // the ref (no re-render while scrolling) and are stored a moment later.
  const [session, setSession] = useState(loadSession)
  const sessionRef = useRef(session)
  const storeTimer = useRef<number | null>(null)
  const restoring = useRef(true) // put the remembered scroll back until the user scrolls
  const storeSession = () => {
    if (storeTimer.current !== null) { clearTimeout(storeTimer.current); storeTimer.current = null }
    try { localStorage.setItem(campaignKey('wiki.session'), JSON.stringify(sessionRef.current)) } catch { /* not remembered this time */ }
  }
  const update = (change: (s: WikiSession) => WikiSession) => {
    const before = sessionRef.current
    const next = change(before)
    if (next === before) return
    if (next.tabs[next.active] !== before.tabs[before.active]) restoring.current = true
    sessionRef.current = next
    setSession(next)
    storeSession()
  }
  const remember = (change: (s: WikiSession) => WikiSession) => {
    sessionRef.current = change(sessionRef.current)
    if (storeTimer.current === null) storeTimer.current = window.setTimeout(storeSession, 300)
  }
  const tab: WikiTab | undefined = session.tabs[session.active]
  const open = tab?.path ? { area: tab.area, path: tab.path } : null
  const shownKey = open ? keyOf(open) : ''
  const readOnly = open?.area === 'private'
  const editing = !!tab?.editing && !readOnly
  const search = session.search
  const searchIn = session.searchIn
  const setSearch = (search: string) => update((s) => ({ ...s, search }))
  const setSearchIn = (searchIn: WikiSession['searchIn']) => update((s) => ({ ...s, searchIn }))

  // ---- the page shown ----------------------------------------------------------------------
  const [page, setPageState] = useState<Page | null>(null)
  const pageRef = useRef<Page | null>(null)
  const setPage = (p: Page | null) => { pageRef.current = p; setPageState(p) }
  const shown = page && keyOf(page) === shownKey ? page : null
  const [missing, setMissing] = useState('') // why the tab's page could not be read
  const [readAgain, setReadAgain] = useState(0)
  const mtimes = useRef(new Map<string, number>()) // each page's file time when this view last read or wrote it
  const writes = useRef<Promise<void>>(Promise.resolve()) // one write at a time, so each knows the file time of the last

  const pagesByArea: PagesByArea = useMemo(
    () => ({ notes: trees.notes ? flatten(trees.notes) : [], party: trees.party ? flatten(trees.party) : [], private: trees.private ? flatten(trees.private) : [] }),
    [trees]
  )

  const reload = useCallback(async () => {
    const [notes, party, priv] = await Promise.all([
      window.api.wikiTree('notes').catch(() => null), window.api.wikiTree('party').catch(() => null), window.api.wikiTree('private').catch(() => null)
    ])
    setTrees({ notes, party, private: priv })
    const [nt, pt, vt] = await Promise.all([
      notes ? window.api.wikiPages('notes') : Promise.resolve([]),
      party ? window.api.wikiPages('party') : Promise.resolve([]),
      priv ? window.api.wikiPages('private') : Promise.resolve([])
    ])
    setTexts({ notes: nt, party: pt, private: vt })
  }, [])

  // Shows a page in this tab, or in a new one. The page being left is saved by the effect that reads the next.
  const go = (area: WikiArea, path: string, newTab = false, edit = false) =>
    update((s) => { const next = openIn(s, area, path, newTab); return edit ? setTab(next, { editing: true }) : next })

  useEffect(() => { void reload() }, [reload])

  // Saves a page's text. 'leave': the page is no longer shown, so if the file changed elsewhere meanwhile
  // the typed text is saved as a copy at once; otherwise the player is asked (the conflict box).
  // A leave that cannot be written at all goes to a copy, else is kept on this PC (keepUnsaved).
  // A leave's text is also kept at once, and dropped when it is saved: when the app is closing, the window
  // may be gone before the write (or the copy after it) is done, and then the text comes back next time.
  function writeText(p: Page, how: 'auto' | 'leave' | 'overwrite'): Promise<void> {
    const key = keyOf(p)
    if (how === 'leave') keepUnsaved(p)
    const shownNow = (): Page | null => (pageRef.current && keyOf(pageRef.current) === key ? pageRef.current : null)
    const job = writes.current.then(async () => {
      try {
        const r = await window.api.wikiWrite(p.area, p.path, p.text, mtimes.current.get(key) ?? null, how === 'overwrite')
        const now = shownNow()
        if (r.ok) {
          dropUnsaved(p)
          mtimes.current.set(key, r.modified)
          if (now && now.text === p.text) setPage({ ...now, dirty: false, conflict: null, failed: undefined })
          setStatus('Saved')
        } else if (how === 'leave') {
          const copy = await window.api.wikiSaveCopy(p.area, p.path, p.text)
          dropUnsaved(p)
          setStatus(`${p.path} was changed elsewhere, so your version was saved as ${copy}`)
        } else if (now) {
          setPage({ ...now, conflict: { theirs: r.theirs, modified: r.modified } })
        }
      } catch (e) {
        const why = reason(e)
        const now = shownNow()
        if (how !== 'leave') { if (now) setPage({ ...now, failed: why }); else setStatus(why); return }
        try {
          const copy = await window.api.wikiSaveCopy(p.area, p.path, p.text)
          dropUnsaved(p)
          setStatus(`Could not save ${p.path} (${why}), so your version was saved as ${copy}`)
        } catch {
          setStatus(keepUnsaved(p)
            ? `Could not save ${p.path} (${why}). Your text is kept and comes back when you open the page again.`
            : `Could not save ${p.path} (${why}), and your text could not be kept.`)
        }
      }
    })
    writes.current = job
    return job
  }
  const flush = () => { const p = pageRef.current; if (p?.dirty) void writeText(p, 'leave') }

  // Read the tab's page when it changes; unsaved text of the page left is saved first.
  useEffect(() => {
    const old = pageRef.current
    if (old && keyOf(old) === shownKey) return
    if (old?.dirty) void writeText(old, 'leave')
    setPage(null)
    setMissing('')
    if (!open) return
    let current = true // a slow read for a tab no longer shown is dropped
    const { area, path } = open
    // After any queued save, so coming straight back to a page reads the text just saved.
    writes.current.then(() => window.api.wikiRead(area, path)).then((p) => {
      if (!current || (pageRef.current && keyOf(pageRef.current) === keyOf(open))) return // put back meanwhile (a failed delete)
      const kept = takeUnsaved(area, path)
      if (kept !== null && kept !== p.content) {
        // Text kept from a failed save: shown unsaved, and the player chooses (nothing is overwritten unasked).
        mtimes.current.set(keyOf(open), -1) // so leaving it saves a copy, not over the file
        setPage({ area, path, text: kept, dirty: true, conflict: { theirs: p.content, modified: p.modified, restored: true } })
        return
      }
      mtimes.current.set(keyOf(open), p.modified)
      setPage({ area, path, text: p.content, dirty: false, conflict: null })
    }, (e: Error) => { if (current) setMissing(e.message) })
    return () => { current = false }
  }, [shownKey, readAgain])

  // Before another campaign or folder is chosen: save now, while the folders are still this page's.
  useEffect(() => {
    saveShown = async () => {
      const p = pageRef.current
      if (p?.dirty) { setPage(null); await writeText(p, 'leave'); setReadAgain((n) => n + 1) }
      await writes.current
    }
    const opener = (area: WikiArea, path: string) => go(area, path, true)
    openShown = opener
    return () => { saveShown = null; if (openShown === opener) openShown = null }
  }, [])

  // Closing the wiki (another screen, pop-out or back) or the window saves at once.
  useEffect(() => {
    const leave = () => { flush(); if (storeTimer.current !== null) storeSession() }
    window.addEventListener('beforeunload', leave)
    return () => { window.removeEventListener('beforeunload', leave); leave() }
  }, [])

  // Files change on disk (Drive syncing, Obsidian): refresh the lists, and the shown page if I have not edited it.
  useEffect(() => {
    return window.api.onWikiChanged(async (area) => {
      await reload()
      const p = pageRef.current
      if (!p) { setReadAgain((n) => n + 1); return } // a page that could not be read may be back
      if (p.area !== area || p.dirty) return
      try {
        const now = await window.api.wikiRead(p.area, p.path)
        if (pageRef.current === p && now.modified !== mtimes.current.get(keyOf(p))) {
          mtimes.current.set(keyOf(p), now.modified)
          setPage({ ...p, text: now.content })
        }
      } catch {
        // the page was removed or renamed elsewhere
      }
    })
  }, [reload])

  // Autosave about a second after the last keystroke.
  useEffect(() => {
    if (!page?.dirty || page.conflict) return
    const timer = setTimeout(() => { if (pageRef.current) void writeText(pageRef.current, 'auto') }, 1000)
    return () => clearTimeout(timer)
  }, [page])

  const edit = (text: string) => { const p = pageRef.current; if (p) setPage({ ...p, text, dirty: true }) }

  async function resolveConflict(choice: 'theirs' | 'mine' | 'copy') {
    const p = pageRef.current
    if (!p?.conflict) return
    if (choice === 'mine') return writeText(p, 'overwrite')
    if (choice === 'copy') {
      const copy = await window.api.wikiSaveCopy(p.area, p.path, p.text)
      setStatus(`Your version was saved as ${copy}`)
    }
    mtimes.current.set(keyOf(p), p.conflict.modified)
    const now = pageRef.current
    if (now && keyOf(now) === keyOf(p)) setPage({ ...now, text: p.conflict.theirs, dirty: false, conflict: null })
    await reload()
  }

  // Before a page or folder moves: save the shown page if it is inside, and read it again from its new place.
  async function settle(area: WikiArea, path: string) {
    const p = pageRef.current
    if (!p || !isUnder(p, area, path)) return
    setPage(null)
    if (p.dirty) await writeText(p, 'leave')
  }

  const folderForNew = open ? open.path.split('/').slice(0, -1).join('/') : ''

  function newPage(area: WikiArea, folder?: string) {
    setAsk({
      title: `New page in ${area === 'notes' ? 'My Notes' : 'Party Wiki'}${folderForNew && open?.area === area ? ` / ${folderForNew}` : ''}`, value: '',
      confirm: async (name) => {
        const dir = folder ?? (open?.area === area ? folderForNew : '')
        const path = `${dir ? `${dir}/` : ''}${name.replace(/\.md$/i, '')}.md`
        try { await window.api.wikiCreatePage(area, path, `# ${name.replace(/\.md$/i, '')}\n`); await reload(); go(area, path, false, true) } catch (e) { setStatus((e as Error).message) }
      }
    })
  }

  // A dated page in My Notes / Sessions for what happened this session, with a share block for the players.
  async function newRecap() {
    const number = pagesByArea.notes.filter((p) => p.startsWith('Sessions/')).length + 1
    const date = new Date().toISOString().slice(0, 10)
    const path = `Sessions/${date} Session ${number}.md`
    const body = `# Session ${number}: ${date}

## Summary


## What happened


## NPCs and places


## Loot and XP


## Open threads / next time


> [!share] Session ${number} recap
> Write here what the players should read.
`
    try { await window.api.wikiCreatePage('notes', path, body); await reload(); go('notes', path, false, true) } catch (e) { setStatus((e as Error).message) }
  }

  function newFolder(area: WikiArea, folder?: string) {
    setAsk({
      title: 'New folder', value: '',
      confirm: async (name) => {
        const dir = folder ?? (open?.area === area ? folderForNew : '')
        try { await window.api.wikiCreateFolder(area, `${dir ? `${dir}/` : ''}${name}`); await reload() } catch (e) { setStatus((e as Error).message) }
      }
    })
  }

  const fileNode = (path: string): WikiTreeNode => ({ type: 'file', path, name: path.split('/').pop()!.replace(/\.md$/i, '') })
  const parentOf = (path: string) => path.split('/').slice(0, -1).join('/')

  // Rename a page (links to it are updated) or a folder.
  function renameNode(area: WikiArea, node: WikiTreeNode) {
    const isFolder = node.type === 'folder'
    setAsk({
      title: isFolder ? 'Rename folder' : 'Rename page (links to it are updated)', value: node.name,
      confirm: async (name) => {
        const dir = parentOf(node.path)
        const next = `${dir ? `${dir}/` : ''}${isFolder ? name : `${name.replace(/\.md$/i, '')}.md`}`
        await moveEntry(area, node.path, next, 'Renamed')
      }
    })
  }

  const renamePage = () => { if (open) renameNode(open.area, fileNode(open.path)) }

  async function deleteNode(area: WikiArea, node: WikiTreeNode) {
    const what = node.type === 'folder' ? `the folder "${node.path}" and everything in it` : `"${node.path}"`
    if (!confirm(`Move ${what} to the Recycle Bin?`)) return
    // The shown page inside is put aside, so no autosave or leave can write it again while it is trashed.
    const p = pageRef.current && isUnder(pageRef.current, area, node.path) ? pageRef.current : null
    if (p) setPage(null)
    try {
      await writes.current // a save already on its way lands before the trash, not after
      await window.api.wikiTrash(area, node.path)
      update((s) => removedPath(s, area, node.path))
      setStatus('Moved to the Recycle Bin.')
    } catch (e) {
      setStatus(reason(e)) // not deleted: the page and any unsaved text come back as they were
      const t = sessionRef.current.tabs[sessionRef.current.active]
      const now = pageRef.current
      if (p && t && keyOf(t) === keyOf(p) && (!now || (keyOf(now) === keyOf(p) && !now.dirty))) setPage(p)
      else if (p?.dirty) void writeText(p, 'leave') // another page is shown by now
    }
    await reload()
  }

  const deletePage = () => { if (open) void deleteNode(open.area, fileNode(open.path)) }

  async function copyNode(area: WikiArea, node: WikiTreeNode) {
    try { const copy = await window.api.wikiCopy(area, node.path); await reload(); setStatus(`Copied to ${copy}.`) } catch (e) { setStatus((e as Error).message) }
  }

  async function copyPath(area: WikiArea, node: WikiTreeNode, system: boolean) {
    await navigator.clipboard.writeText(system ? await window.api.wikiFullPath(area, node.path) : node.path)
    setStatus('Path copied.')
  }

  // Every folder in an area, for "Move to...".
  const foldersOf = (nodes: WikiTreeNode[]): string[] => nodes.flatMap((n) => (n.type === 'folder' ? [n.path, ...foldersOf(n.children ?? [])] : []))

  async function moveNodeTo(area: WikiArea, node: WikiTreeNode, folder: string) {
    await moveEntry(area, node.path, `${folder ? `${folder}/` : ''}${node.path.split('/').pop()}`, 'Moved')
  }

  // Rename or move a page or folder; its tabs, open folders and searched folder follow it.
  async function moveEntry(area: WikiArea, from: string, to: string, done: string) {
    try {
      await settle(area, from)
      const changed = await window.api.wikiMove(area, from, to)
      update((s) => renamedPath(s, area, from, to))
      setStatus(changed.length ? `${done}. Links updated in: ${changed.join(', ')}` : `${done}.`)
      await reload()
    } catch (e) {
      setStatus((e as Error).message)
    } finally {
      setReadAgain((n) => n + 1) // the shown page, put aside by settle, is read again
    }
  }

  // The right-click menu, with the choices Obsidian offers that this wiki can do.
  type MenuItem = { label: string; icon: string; run: () => void; danger?: boolean; gapBefore?: boolean }
  function menuItems(area: WikiArea, node: WikiTreeNode): MenuItem[] {
    const ro = area === 'private'
    const isFolder = node.type === 'folder'
    const items: MenuItem[] = []
    if (isFolder) {
      if (!ro) items.push({ label: 'New note', icon: '📝', run: () => newPage(area, node.path) }, { label: 'New folder', icon: '📁', run: () => newFolder(area, node.path) })
    } else {
      items.push({ label: 'Open', icon: '📄', run: () => go(area, node.path) }, { label: 'Open in new tab', icon: '📑', run: () => go(area, node.path, true) })
    }
    if (!ro) items.push({ label: 'Make a copy', icon: '⧉', run: () => void copyNode(area, node), gapBefore: true },
      { label: isFolder ? 'Move folder to…' : 'Move file to…', icon: '↦', run: () => setMoving({ area, node, target: parentOf(node.path) }) })
    if (isFolder) items.push({ label: 'Search in folder', icon: '🔍', run: () => { setSearchIn({ area, path: node.path }); setSearch('') } })
    items.push({ label: 'Copy path (in the wiki)', icon: '⎘', run: () => void copyPath(area, node, false), gapBefore: true },
      { label: 'Copy path (on this PC)', icon: '⎘', run: () => void copyPath(area, node, true) })
    if (!isFolder) items.push({ label: 'Open in default app', icon: '↗', run: () => void window.api.wikiOpenExternal(area, node.path), gapBefore: true })
    items.push({ label: 'Show in system explorer', icon: '↗', run: () => void window.api.wikiReveal(area, node.path), gapBefore: isFolder })
    if (!ro) items.push({ label: 'Rename…', icon: '✎', run: () => renameNode(area, node), gapBefore: true },
      { label: 'Delete', icon: '🗑', run: () => void deleteNode(area, node), danger: true })
    return items
  }

  // DM: copy the shared and secret parts of notes to the Party Wiki and the players' private folders.
  async function publish(scope: 'all' | 'page') {
    const p = pageRef.current
    if (scope === 'page' && p?.dirty) {
      await writeText(p, 'auto') // publishing reads the file, so the typed text goes there first
      if (pageRef.current?.dirty) { setStatus('Save this page first (see above), then publish.'); return }
    }
    try {
      const r = await window.api.wikiPublish(scope, open?.path)
      const secrets = Object.entries(r.secrets).map(([p, n]) => `${n} for ${p}`).join(', ')
      setStatus(`Published ${r.pages} page${r.pages === 1 ? '' : 's'}: ${r.shared} shared part${r.shared === 1 ? '' : 's'}${secrets ? `, secrets: ${secrets}` : ''}.${r.warnings.length ? ` ${r.warnings.join(' ')}` : ''}`)
    } catch (e) { setStatus((e as Error).message) }
  }

  // Wraps the selected text in the editor as a shared part, or a secret for one player.
  function markSelection(kind: 'share' | 'secret') {
    const el = editorRef.current
    if (!el) return
    const start = el.selectionStart
    const end = el.selectionEnd
    if (start === end) { setStatus('Select some text in the editor first.'); return }
    const before = pageRef.current
    const apply = (title: string, player: string) => {
      const now = pageRef.current
      // The selection belongs to the text as it was; if the page or its text changed meanwhile, do nothing.
      if (!before || !now || keyOf(now) !== keyOf(before) || now.text !== before.text) { setStatus('The page changed; select the text again.'); return }
      const text = now.text
      const selected = text.slice(start, end)
      const wrapped = kind === 'share' ? wrapAsShare(selected, title) : wrapAsSecret(selected, player, title)
      edit(text.slice(0, start) + wrapped + text.slice(end))
    }
    setAsk({
      title: kind === 'share' ? 'Heading for the part you are sharing (optional)' : 'Which player is this secret for? (their name, as set in Settings)', value: '',
      confirm: (value) => apply(kind === 'share' ? value : '', kind === 'secret' ? value : ''), allowEmpty: kind === 'share'
    })
  }

  // Plain text for pasting into WhatsApp: the shared parts of a DM note, or the whole page.
  async function copyForWhatsApp() {
    if (!shown) return
    const { text } = shown
    const name = shown.path.split('/').pop()!.replace(/\.md$/i, '')
    const blocks = extractShareBlocks(text).filter((b) => b.kind === 'share')
    const body = blocks.length ? blocks : [{ kind: 'share' as const, player: null, title: '', body: splitFrontMatter(text).body.trim() }]
    await navigator.clipboard.writeText(whatsappText(name, body))
    setStatus('Copied. Paste it into WhatsApp.')
  }

  async function chooseFolder(setting: 'notesFolder' | 'partyWikiFolder' | 'privateFolder') {
    if (await window.api.chooseFolder(setting)) { await reload(); setReadAgain((n) => n + 1) }
  }

  // A page in the tree, search results or "linked from". Click: this tab. Ctrl+click or middle-click: a new tab.
  // Right-click: the page menu.
  const opener = (area: WikiArea, path: string, then?: (newTab: boolean) => void) => ({
    onClick: (e: React.MouseEvent) => { const newTab = e.ctrlKey || e.metaKey; go(area, path, newTab); then?.(newTab) },
    onMouseDown: (e: React.MouseEvent) => { if (e.button === 1) e.preventDefault() }, // no autoscroll
    onAuxClick: (e: React.MouseEvent) => { if (e.button === 1) { go(area, path, true); then?.(true) } },
    onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, area, node: fileNode(path) }) }
  })

  // Click in the page: open a wiki link (Ctrl or middle button: in a new tab), or offer to create a page that does not exist yet.
  const linkAt = (e: React.MouseEvent) => (e.target as HTMLElement).closest('a.wikilink') as HTMLAnchorElement | null
  async function onPageClick(e: React.MouseEvent, newTab: boolean) {
    const a = linkAt(e)
    if (!a) return
    e.preventDefault()
    if (a.dataset.path && a.dataset.area) return go(a.dataset.area as WikiArea, a.dataset.path, newTab)
    if (newTab) return
    const name = a.dataset.target ?? ''
    if (open && confirm(`There is no page called "${name}". Create it?`)) {
      const path = `${name.replace(/\.md$/i, '')}.md`
      try { await window.api.wikiCreatePage(open.area, path, `# ${name}\n`); await reload(); go(open.area, path, false, true) } catch (err) { setStatus((err as Error).message) }
    }
  }

  const text = shown?.text ?? ''
  const html = useMemo(() => (shown ? renderPage(text, shown.area, shown.path) : ''), [text, shownKey, shown !== null, pagesByArea])
  useEffect(() => { if (readRef.current && shown) decorate(readRef.current, shown.area, shown.path, pagesByArea) }, [html, shownKey, pagesByArea, editing])

  // Scroll: put the tab's remembered place back once the page is drawn, and again as its images load,
  // until the user scrolls. Scrolling itself is only noted, without drawing the page again.
  const restore = () => {
    const t = sessionRef.current.tabs[sessionRef.current.active]
    if (!restoring.current || !t) return
    if (mainRef.current) mainRef.current.scrollTop = t.pageTop
    if (editorRef.current) editorRef.current.scrollTop = t.editTop
  }
  useEffect(restore, [html, shownKey, session.active, editing])
  useEffect(() => {
    const main = mainRef.current
    main?.addEventListener('load', restore, true) // images; load does not bubble
    return () => main?.removeEventListener('load', restore, true)
  }, [])
  const userScrolls = () => { restoring.current = false }
  const noteScroll = (field: 'pageTop' | 'editTop') => (e: React.UIEvent<HTMLElement>) => {
    const top = e.currentTarget.scrollTop
    if (!restoring.current) remember((s) => setTab(s, { [field]: top }))
  }

  // The tree's scroll comes back once the folders are listed (search results: once the texts are read).
  // The right-hand panel's comes back once the page and the texts it links from are there.
  const treeRestored = useRef(false)
  const sideRestored = useRef(false)
  useEffect(() => {
    const s = sessionRef.current
    const ready = s.search.trim() || s.searchIn ? texts !== NO_TEXTS : !!(trees.notes || trees.party || trees.private)
    if (!treeRestored.current && treeRef.current && ready) { treeRestored.current = true; treeRef.current.scrollTop = s.treeTop }
    if (!sideRestored.current && sideRef.current && shown && texts !== NO_TEXTS) { sideRestored.current = true; sideRef.current.scrollTop = s.sideTop }
  }, [trees, texts, shown !== null])

  // Ctrl+W closes the tab (not the window), Ctrl+Tab and Ctrl+Shift+Tab switch tabs.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  keys.current = (e) => {
    if (!e.ctrlKey || e.altKey) return
    if (e.key.toLowerCase() === 'w') { e.preventDefault(); update((s) => closeTab(s, s.active)) }
    else if (e.key === 'Tab') { e.preventDefault(); update((s) => cycleTab(s, e.shiftKey ? -1 : 1)) }
  }
  useEffect(() => {
    const d = doc()
    const onKey = (e: KeyboardEvent) => keys.current(e)
    d.addEventListener('keydown', onKey)
    return () => d.removeEventListener('keydown', onKey)
  }, [])

  const props = shown ? readProperties(splitFrontMatter(text).front) : []
  const tags = shown ? extractTags(splitFrontMatter(text).body) : []
  const linkedFrom = open
    ? backlinks(open.path, texts[open.area], pagesByArea[open.area])
    : []

  // Not on every keystroke in the editor: lowercasing every page's text is slow in a big wiki.
  const results = useMemo(() => search.trim() || searchIn
    ? AREAS.flatMap(({ area }) => texts[area]
        .filter((p) => !searchIn || (area === searchIn.area && p.path.startsWith(`${searchIn.path}/`)))
        .filter((p) => !search.trim() || p.path.toLowerCase().includes(search.toLowerCase()) || p.text.toLowerCase().includes(search.toLowerCase()))
        .map((p) => ({ area, path: p.path })))
    : [], [texts, search, searchIn])

  function renderNodes(area: WikiArea, nodes: WikiTreeNode[], depth = 0): React.ReactNode {
    return nodes.map((n) => {
      const key = `${area}:${n.path}`
      if (n.type === 'folder') {
        const isOpen = session.expanded.includes(key)
        const note = folderNote(n.path, pagesByArea[area])
        return (
          <div key={key}>
            <button className="tree-row" style={{ paddingLeft: depth * 12 }} onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, area, node: n }) }} onClick={(e) => {
              update((s) => ({ ...s, expanded: s.expanded.includes(key) ? s.expanded.filter((k) => k !== key) : [...s.expanded, key] }))
              if (note) go(area, note, e.ctrlKey || e.metaKey)
            }}>{isOpen ? '▾' : '▸'} {n.name}</button>
            {isOpen && renderNodes(area, n.children ?? [], depth + 1)}
          </div>
        )
      }
      return (
        <button key={key} className={`tree-row ${open?.area === area && open.path === n.path ? 'on' : ''}`} style={{ paddingLeft: depth * 12 + 12 }}
          {...opener(area, n.path)}>{n.name}</button>
      )
    })
  }

  return (
    <div className="wiki" ref={rootRef}>
      <div className="wiki-bar">
        <strong>Wiki</strong>
        <button className="small" disabled={readOnly} onClick={() => newPage(open?.area ?? 'notes')}>New page</button>
        <button className="small" onClick={() => void newRecap()} title="A dated page in My Notes / Sessions for this session's recap, loot and XP">New session recap</button>
        <button className="small" disabled={readOnly} onClick={() => newFolder(open?.area ?? 'notes')}>New folder</button>
        <button className="small" disabled={!open || readOnly} onClick={renamePage}>Rename</button>
        <button className="small danger" disabled={!open || readOnly} onClick={deletePage}>Delete</button>
        {role === 'dm' && <button className="small" disabled={open?.area !== 'notes'} onClick={() => publish('page')} title="Copy the shared and secret parts of this page to the players">Publish this page</button>}
        {role === 'dm' && <button className="small" onClick={() => publish('all')} title="Publish every note that has shared or secret parts (end of session)">Publish all</button>}
        <button className="small" disabled={!open} onClick={copyForWhatsApp} title="Copy the shared text so you can paste it into WhatsApp">Copy for WhatsApp</button>
        <button className="small" onClick={() => void reload()}>Refresh</button>
        <span className="muted small wiki-status">{page?.dirty ? (page.failed ? `Not saved: ${page.failed}` : 'Unsaved…') : status}</span>
        {onPopOut && <button className="small" onClick={onPopOut} title="Open the wiki in its own window">Pop out</button>}
        <button className="small" onClick={onClose}>{onPopOut ? 'Back to the sheet' : 'Close window'}</button>
      </div>
      <div className="wiki-body">
        <aside className="wiki-tree" ref={treeRef} onScroll={(e) => { const top = e.currentTarget.scrollTop; remember((s) => ({ ...s, treeTop: top })) }}>
          <input type="text" className="text-input" placeholder="Search pages and text…" value={search} onChange={(e) => setSearch(e.target.value)} />
          {searchIn && <div className="small"><span className="chip">in {searchIn.path}</span> <button className="small" onClick={() => setSearchIn(null)}>Clear</button></div>}
          {search.trim() || searchIn ? (
            <div>
              {results.length === 0 && <p className="muted small">Nothing found.</p>}
              {results.map((r) => <button key={`${r.area}${r.path}`} className="tree-row" {...opener(r.area, r.path, (newTab) => { if (!newTab) setSearch('') })}>
                <span className="chip">{r.area === 'notes' ? 'Mine' : r.area === 'party' ? 'Party' : 'DM'}</span> {r.path.replace(/\.md$/i, '')}</button>)}
            </div>
          ) : AREAS.map(({ area, title, setting }) => (
            <div key={area} className="wiki-area">
              <div className="small-label">{title}</div>
              {trees[area] === null ? (
                <div><p className="muted small">No folder chosen.</p><button className="small" onClick={() => chooseFolder(setting)}>Choose folder…</button></div>
              ) : renderNodes(area, trees[area]!)}
            </div>
          ))}
        </aside>
        <main className="wiki-page" ref={mainRef} onScroll={noteScroll('pageTop')} onWheel={userScrolls} onMouseDown={userScrolls} onKeyDown={userScrolls} onTouchStart={userScrolls}>
          <WikiTabs tabs={session.tabs} active={session.active} onSelect={(i) => update((s) => ({ ...s, active: i }))}
            onClose={(i) => update((s) => closeTab(s, i))} onAdd={() => update(addEmptyTab)} onMove={(from, to) => update((s) => moveTab(s, from, to))} />
          {!open && <p className="muted">Pick a page on the left, or make a new one. My Notes stay on your PC; the Party Wiki is the shared folder. Ctrl+click or middle-click opens a page in a new tab.</p>}
          {open && (
            <>
              <div className="wiki-title">
                <h2>{open.path.split('/').pop()!.replace(/\.md$/i, '')}</h2>
                <span className="muted small">{open.area === 'notes' ? 'My Notes' : open.area === 'party' ? 'Party Wiki' : 'From the DM'} / {open.path}</span>
                {!readOnly && shown && <button className="small" onClick={() => update((s) => setTab(s, { editing: !editing }))}>{editing ? 'Done' : 'Edit'}</button>}
                {editing && open.area === 'notes' && (
                  <>
                    <button className="small" onClick={() => markSelection('share')} title="Mark the selected text as shared with the whole party">Share selection</button>
                    <button className="small" onClick={() => markSelection('secret')} title="Mark the selected text as a secret for one player">Secret for…</button>
                  </>
                )}
              </div>
              {missing && !shown && <p className="wiki-missing">This page could not be read ({missing}). It may have been renamed or deleted outside the app, or its wiki folder is not chosen. Close the tab, or choose the folder.</p>}
              {shown?.conflict && (
                <div className="conflict">
                  <strong>{shown.conflict.restored
                    ? 'This is your text from an earlier save that failed. The file on disk is unchanged; choose which to keep.'
                    : 'This page was changed somewhere else while you had it open.'}</strong>
                  <div>
                    <button onClick={() => resolveConflict('theirs')}>Load their version</button>{' '}
                    <button onClick={() => resolveConflict('mine')}>Keep mine (overwrite)</button>{' '}
                    <button onClick={() => resolveConflict('copy')}>Save mine as a copy</button>
                  </div>
                </div>
              )}
              {shown && <div className={editing ? 'wiki-split' : ''}>
                {editing && <textarea ref={editorRef} className="wiki-editor" value={text} spellCheck onChange={(e) => edit(e.target.value)} onScroll={noteScroll('editTop')} />}
                <div ref={readRef} className="wiki-read" onClick={(e) => void onPageClick(e, e.ctrlKey || e.metaKey)} dangerouslySetInnerHTML={{ __html: html }}
                  onMouseDown={(e) => { if (e.button === 1 && linkAt(e)) e.preventDefault() }} onAuxClick={(e) => { if (e.button === 1) void onPageClick(e, true) }}
                  onContextMenu={(e) => { const a = linkAt(e); if (a?.dataset.path && a.dataset.area) { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, area: a.dataset.area as WikiArea, node: fileNode(a.dataset.path) }) } }} />
              </div>}
            </>
          )}
        </main>
        <aside className="wiki-side" ref={sideRef} onScroll={(e) => { const top = e.currentTarget.scrollTop; remember((s) => ({ ...s, sideTop: top })) }}>
          {open && shown && (
            <>
              <div className="small-label">Properties</div>
              {props.length === 0 && tags.length === 0 && <p className="muted small">None.</p>}
              {props.map((p) => <div key={p.key} className="small"><b>{p.key}</b> {p.value}</div>)}
              {tags.length > 0 && <div className="small">{tags.map((t) => <span key={t} className="chip">#{t}</span>)}</div>}
              <div className="small-label" style={{ marginTop: '1rem' }}>Linked from</div>
              {linkedFrom.length === 0 && <p className="muted small">No page links here.</p>}
              {linkedFrom.map((p) => <button key={p} className="tree-row" {...opener(open.area, p)}>{p.replace(/\.md$/i, '')}</button>)}
            </>
          )}
        </aside>
      </div>
      {menu && <div className="menu-backdrop" onClick={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null) }} />}
      {menu && (
        <div className="context-menu" style={{ left: Math.min(menu.x, window.innerWidth - 240), top: Math.min(menu.y, window.innerHeight - 380) }} onClick={(e) => e.stopPropagation()}>
          {menuItems(menu.area, menu.node).map((item) => (
            <div key={item.label}>
              {item.gapBefore && <hr />}
              <button className={item.danger ? 'danger' : ''} onClick={() => { setMenu(null); item.run() }}><span className="menu-icon">{item.icon}</span>{item.label}</button>
            </div>
          ))}
        </div>
      )}
      {moving && (
        <div className="modal-backdrop">
          <div className="modal levelup ask">
            <h3>Move {moving.node.type === 'folder' ? 'folder' : 'file'} "{moving.node.name}" to…</h3>
            <select value={moving.target} onChange={(e) => setMoving({ ...moving, target: e.target.value })}>
              <option value="">(top of {moving.area === 'notes' ? 'My Notes' : 'the Party Wiki'})</option>
              {foldersOf(trees[moving.area] ?? []).filter((f) => f !== moving.node.path && !f.startsWith(`${moving.node.path}/`)).map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
            <footer>
              <button onClick={() => setMoving(null)}>Cancel</button>
              <button className="primary" onClick={() => { const m = moving; setMoving(null); void moveNodeTo(m.area, m.node, m.target) }}>Move</button>
            </footer>
          </div>
        </div>
      )}
      {ask && (
        <div className="modal-backdrop">
          <div className="modal levelup ask">
            <h3>{ask.title}</h3>
            <input autoFocus type="text" className="text-input" value={ask.value} onChange={(e) => setAsk({ ...ask, value: e.target.value })}
              onKeyDown={(e) => { if (e.key === 'Enter' && (ask.value.trim() || ask.allowEmpty)) { ask.confirm(ask.value.trim()); setAsk(null) } }} />
            <footer>
              <button onClick={() => setAsk(null)}>Cancel</button>
              <button className="primary" disabled={!ask.value.trim() && !ask.allowEmpty} onClick={() => { ask.confirm(ask.value.trim()); setAsk(null) }}>OK</button>
            </footer>
          </div>
        </div>
      )}
    </div>
  )
}
