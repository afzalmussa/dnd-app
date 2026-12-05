// The wiki's tabs and what is remembered about them. Pure functions; every change returns a new session.

import type { Area } from './wiki'

export interface WikiTab {
  area: Area
  path: string // '' is an empty tab
  editing: boolean
  pageTop: number // scroll position when reading
  editTop: number // scroll position when editing
}

export interface WikiSession {
  tabs: WikiTab[]
  active: number
  expanded: string[]
  search: string
  searchIn: { area: Area; path: string } | null
  treeTop: number
  sideTop: number // the right-hand panel
}

export function emptySession(): WikiSession {
  return { tabs: [], active: 0, expanded: [], search: '', searchIn: null, treeTop: 0, sideTop: 0 }
}

const newTabFor = (area: Area, path: string): WikiTab => ({ area, path, editing: false, pageTop: 0, editTop: 0 })

// ---- reading saved state ---------------------------------------------------------------------

const record = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {})
const isArea = (v: unknown): v is Area => v === 'notes' || v === 'party' || v === 'private'
const text = (v: unknown): string => (typeof v === 'string' ? v : '')
const offset = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)

function readTab(raw: unknown): WikiTab {
  const t = record(raw)
  // A path without a known area could open the wrong page, so such a tab is left empty.
  return {
    area: isArea(t.area) ? t.area : 'notes', path: isArea(t.area) ? text(t.path) : '',
    editing: t.editing === true, pageTop: offset(t.pageTop), editTop: offset(t.editTop)
  }
}

export function readSession(raw: unknown): WikiSession {
  const s = record(raw)
  const tabs = Array.isArray(s.tabs) ? s.tabs.map(readTab) : []
  const active = Number.isInteger(s.active) ? (s.active as number) : 0
  const within = record(s.searchIn)
  return {
    tabs,
    active: Math.max(0, Math.min(active, tabs.length - 1)),
    expanded: Array.isArray(s.expanded) ? s.expanded.filter((k): k is string => typeof k === 'string') : [],
    search: text(s.search),
    searchIn: isArea(within.area) && typeof within.path === 'string' ? { area: within.area, path: within.path } : null,
    treeTop: offset(s.treeTop),
    sideTop: offset(s.sideTop)
  }
}

// ---- tabs ------------------------------------------------------------------------------------

const has = (s: WikiSession, index: number): boolean => Number.isInteger(index) && index >= 0 && index < s.tabs.length

// Shows a page: in the active tab, or in a new one. An empty active tab is filled either way.
export function openIn(s: WikiSession, area: Area, path: string, newTab: boolean): WikiSession {
  const current = s.tabs[s.active]
  const tab = newTabFor(area, path)
  if (!current || (newTab && current.path !== '')) return { ...s, tabs: [...s.tabs, tab], active: s.tabs.length }
  if (!newTab && current.area === area && current.path === path) return s
  return { ...s, tabs: s.tabs.map((t, i) => (i === s.active ? tab : t)) }
}

export function addEmptyTab(s: WikiSession): WikiSession {
  return { ...s, tabs: [...s.tabs, newTabFor('notes', '')], active: s.tabs.length }
}

// Closing the active tab activates its right neighbour, else the left one.
export function closeTab(s: WikiSession, index: number): WikiSession {
  if (!has(s, index)) return s
  const tabs = s.tabs.filter((_, i) => i !== index)
  const active = index < s.active ? s.active - 1 : s.active
  return { ...s, tabs, active: Math.max(0, Math.min(active, tabs.length - 1)) }
}

export function moveTab(s: WikiSession, from: number, to: number): WikiSession {
  if (!has(s, from) || !has(s, to) || from === to) return s
  const tabs = [...s.tabs]
  tabs.splice(to, 0, ...tabs.splice(from, 1))
  return { ...s, tabs, active: tabs.indexOf(s.tabs[s.active]) }
}

export function cycleTab(s: WikiSession, delta: 1 | -1): WikiSession {
  if (s.tabs.length === 0) return s
  return { ...s, active: (s.active + delta + s.tabs.length) % s.tabs.length }
}

// ---- following the files ---------------------------------------------------------------------

// `path` is a page, or a folder holding the tab's page (or the open or searched folder).
const isUnder = (tab: { area: Area; path: string }, area: Area, path: string): boolean =>
  tab.area === area && (tab.path === path || tab.path.startsWith(`${path}/`))

// Open folders are kept as `${area}:${path}`.
const folderKey = (key: string): { area: Area; path: string } | null => {
  const i = key.indexOf(':')
  const area = key.slice(0, i)
  return isArea(area) ? { area, path: key.slice(i + 1) } : null
}

export function renamedPath(s: WikiSession, area: Area, from: string, to: string): WikiSession {
  const moved = <T extends { area: Area; path: string }>(x: T): T => (isUnder(x, area, from) ? { ...x, path: to + x.path.slice(from.length) } : x)
  return {
    ...s,
    tabs: s.tabs.map(moved),
    expanded: s.expanded.map((k) => { const f = folderKey(k); return f && isUnder(f, area, from) ? `${area}:${moved(f).path}` : k }),
    searchIn: s.searchIn && moved(s.searchIn)
  }
}

export function removedPath(s: WikiSession, area: Area, path: string): WikiSession {
  // From the right, so the indexes still to be checked do not shift.
  const closed = s.tabs.reduceRight((next, t, i) => (isUnder(t, area, path) ? closeTab(next, i) : next), s)
  return {
    ...closed,
    expanded: s.expanded.filter((k) => { const f = folderKey(k); return !(f && isUnder(f, area, path)) }),
    searchIn: s.searchIn && isUnder(s.searchIn, area, path) ? null : s.searchIn
  }
}
