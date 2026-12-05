import { describe, expect, it } from 'vitest'
import {
  addEmptyTab, closeTab, cycleTab, emptySession, moveTab, openIn, readSession, removedPath, renamedPath,
  type WikiSession
} from '../../src/shared/wiki/tabs'

const three = (): WikiSession => ['a.md', 'b.md', 'c.md'].reduce((s, p) => openIn(s, 'notes', p, true), emptySession())
const paths = (s: WikiSession) => s.tabs.map((t) => t.path)
const at = (s: WikiSession, active: number): WikiSession => ({ ...s, active })

describe('openIn', () => {
  it('makes a tab when there is none', () => {
    const s = openIn(emptySession(), 'notes', 'a.md', false)
    expect(s.tabs).toEqual([{ area: 'notes', path: 'a.md', editing: false, pageTop: 0, editTop: 0 }])
    expect(s.active).toBe(0)
  })
  it('replaces the active tab and resets its view', () => {
    const s = three()
    s.tabs[2] = { ...s.tabs[2], editing: true, pageTop: 5, editTop: 7 }
    const next = openIn(s, 'party', 'd.md', false)
    expect(paths(next)).toEqual(['a.md', 'b.md', 'd.md'])
    expect(next.tabs[2]).toEqual({ area: 'party', path: 'd.md', editing: false, pageTop: 0, editTop: 0 })
  })
  it('changes nothing for the page already shown', () => {
    const s = three()
    expect(openIn(s, 'notes', 'c.md', false)).toBe(s)
  })
  it('appends and activates a new tab', () => {
    const next = openIn(at(three(), 0), 'notes', 'a.md', true)
    expect(paths(next)).toEqual(['a.md', 'b.md', 'c.md', 'a.md'])
    expect(next.active).toBe(3)
  })
  it('fills an empty tab, new tab asked or not', () => {
    for (const newTab of [false, true]) {
      const next = openIn(addEmptyTab(three()), 'notes', 'd.md', newTab)
      expect(paths(next)).toEqual(['a.md', 'b.md', 'c.md', 'd.md'])
      expect(next.active).toBe(3)
    }
  })
})

describe('closing, moving, cycling', () => {
  it('closing the active tab activates the right neighbour, else the left', () => {
    const mid = closeTab(at(three(), 1), 1)
    expect(mid.tabs[mid.active].path).toBe('c.md')
    const end = closeTab(three(), 2)
    expect(end.tabs[end.active].path).toBe('b.md')
  })
  it('closing a tab before the active one keeps the same page active', () => {
    const s = closeTab(three(), 0)
    expect(s.tabs[s.active].path).toBe('c.md')
  })
  it('closing the last tab leaves none', () => {
    const s = closeTab(openIn(emptySession(), 'notes', 'a.md', false), 0)
    expect(s.tabs).toEqual([])
    expect(s.active).toBe(0)
  })
  it('ignores an index that is not there', () => {
    const s = three()
    expect(closeTab(s, 9)).toBe(s)
    expect(moveTab(s, 0, 9)).toBe(s)
    expect(cycleTab(emptySession(), 1)).toEqual(emptySession())
  })
  it('moving keeps the same page active', () => {
    for (const active of [0, 1, 2]) {
      const s = moveTab(at(three(), active), 0, 2)
      expect(paths(s)).toEqual(['b.md', 'c.md', 'a.md'])
      expect(s.tabs[s.active].path).toBe(['a.md', 'b.md', 'c.md'][active])
    }
  })
  it('cycling wraps', () => {
    expect(cycleTab(three(), 1).active).toBe(0)
    expect(cycleTab(at(three(), 0), -1).active).toBe(2)
  })
})

describe('rename and remove', () => {
  const mixed = (): WikiSession => openIn(openIn(openIn(emptySession(), 'notes', 'a/x.md', true), 'notes', 'ab/y.md', true), 'party', 'a/x.md', true)
  it('renames every page under a folder, in that area only', () => {
    expect(paths(renamedPath(mixed(), 'notes', 'a', 'z/a'))).toEqual(['z/a/x.md', 'ab/y.md', 'a/x.md'])
  })
  it('renames a single page and keeps its view', () => {
    const s = mixed()
    s.tabs[1] = { ...s.tabs[1], editing: true, pageTop: 4 }
    expect(renamedPath(s, 'notes', 'ab/y.md', 'q.md').tabs[1]).toEqual({ area: 'notes', path: 'q.md', editing: true, pageTop: 4, editTop: 0 })
  })
  it('closes the tabs of a removed folder or page', () => {
    const s = removedPath(at(mixed(), 1), 'notes', 'a')
    expect(paths(s)).toEqual(['ab/y.md', 'a/x.md'])
    expect(s.tabs[s.active].path).toBe('ab/y.md')
    expect(paths(removedPath(mixed(), 'notes', 'ab/y.md'))).toEqual(['a/x.md', 'a/x.md'])
    expect(removedPath(openIn(openIn(emptySession(), 'notes', 'a/x.md', true), 'notes', 'a/y.md', true), 'notes', 'a').tabs).toEqual([])
  })
  it('open folders and the searched folder follow a rename', () => {
    const s = { ...mixed(), expanded: ['notes:a', 'notes:a/b', 'notes:ab', 'party:a'], searchIn: { area: 'notes' as const, path: 'a/b' } }
    const next = renamedPath(s, 'notes', 'a', 'z')
    expect(next.expanded).toEqual(['notes:z', 'notes:z/b', 'notes:ab', 'party:a'])
    expect(next.searchIn).toEqual({ area: 'notes', path: 'z/b' })
    expect(renamedPath(s, 'party', 'a', 'z').searchIn).toEqual({ area: 'notes', path: 'a/b' })
  })
  it('open folders and the searched folder go with a removed folder', () => {
    const s = { ...mixed(), expanded: ['notes:a', 'notes:a/b', 'notes:ab', 'party:a'], searchIn: { area: 'notes' as const, path: 'a/b' } }
    const next = removedPath(s, 'notes', 'a')
    expect(next.expanded).toEqual(['notes:ab', 'party:a'])
    expect(next.searchIn).toBeNull()
    expect(removedPath(s, 'notes', 'ab').searchIn).toEqual({ area: 'notes', path: 'a/b' })
  })
})

describe('readSession', () => {
  it('gives defaults for nonsense', () => {
    for (const raw of [null, undefined, 5, 'x', [], { tabs: 'x' }]) expect(readSession(raw)).toEqual(emptySession())
  })
  it('reads back what was saved', () => {
    const s: WikiSession = { ...three(), expanded: ['notes:a'], search: 'inn', searchIn: { area: 'party', path: 'a' }, treeTop: 12, sideTop: 7 }
    expect(readSession(JSON.parse(JSON.stringify(s)))).toEqual(s)
  })
  it('repairs bad parts and clamps active', () => {
    const empty = { area: 'notes', path: '', editing: false, pageTop: 0, editTop: 0 }
    const s = readSession({
      tabs: [{ area: 'party' }, null, { area: 'bogus', path: 'a.md', pageTop: -3 }], active: 99,
      expanded: ['k', 3], search: 4, searchIn: { area: 'notes' }, treeTop: 'x', sideTop: -1
    })
    expect(s).toEqual({ ...emptySession(), tabs: [{ ...empty, area: 'party' }, empty, empty], active: 2, expanded: ['k'] })
    expect(readSession({ tabs: [{}], active: -1 }).active).toBe(0)
    expect(readSession({ tabs: [{}, {}], active: 0.5 }).active).toBe(0)
  })
})
