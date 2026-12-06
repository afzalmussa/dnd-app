import { describe, expect, it } from 'vitest'
import { parseInitiative, publicMap, screenInitiative, screenView, type InitiativeInput } from '../../src/shared/rules/screenView'
import { newMap, revealAll, setRevealed, type GameMap, type Pin, type Template, type Token } from '../../src/shared/rules/maps'
import type { DmPrep, ScreenSetting } from '../../src/shared/rules/dmPrep'
import type { Combatant, EncounterState } from '../../src/shared/rules/encounter'

const image = { id: 'a'.repeat(64) + '.png', width: 1000, height: 600 } // 20 px grid: 50 x 30 cells
const tok = (o: Partial<Token>): Token => ({ id: 't', label: 'x', color: '#f00', size: 1, col: 0, row: 0, hidden: false, owner: null, ...o })
const pin = (o: Partial<Pin>): Pin => ({ id: 'p', x: 0.01, y: 0.01, label: 'x', page: null, revealed: true, ...o })
const tpl = (o: Partial<Template>): Template => ({ id: 'tp', shape: 'sphere', feet: 10, x: 1, y: 1, angle: 0, color: '#00f', shown: true, ...o })
const screen = (o: Partial<ScreenSetting>): ScreenSetting => ({ show: { kind: 'blank' }, initiative: false, enemyNames: false, ...o })
const fighter = (o: Partial<Combatant>): Combatant => ({
  id: 'c', name: 'x', monsterId: null, player: false, initiative: 10, hpMax: 7, hp: 7, ac: 15, xp: 50, conditions: [], note: '', ...o,
})

function sentinelPrep(): DmPrep {
  // cells (0..4, 0..4) revealed; everything else fogged
  let shown: GameMap = setRevealed(newMap('SECRET-SENTINEL-1', image, 'SECRET-SENTINEL-id'), { col: 0, row: 0 }, { col: 4, row: 4 }, true)
  // pad bits past the 1500th cell set in the stored bit set; they must not reach the screen
  const raw = atob(shown.fog.cells)
  const padded = raw.slice(0, 187) + String.fromCharCode(raw.charCodeAt(187) | 0xf0)
  shown = {
    ...shown,
    fog: { on: true, cells: btoa(padded) },
    tokens: [
      tok({ id: 'a', label: 'Visible Hero', col: 1, row: 1, owner: 'SECRET-SENTINEL-9' }),
      tok({ id: 'b', label: 'SECRET-SENTINEL-2', col: 2, row: 2, hidden: true }),
      tok({ id: 'c', label: 'SECRET-SENTINEL-3', col: 20, row: 20 }),
    ],
    templates: [tpl({ id: 'shown' }), tpl({ id: 'off', color: 'SECRET-SENTINEL-7', shown: false }), tpl({ id: 'fogged', color: 'SECRET-SENTINEL-11', x: 20.5, y: 20 })],
    pins: [
      pin({ id: 'p1', label: 'Old Well', x: 0.03, y: 0.05 }), // cell (1, 1)
      pin({ id: 'p2', label: 'SECRET-SENTINEL-4', x: 0.5, y: 0.5 }), // cell (25, 15), fogged
      pin({ id: 'p3', label: 'SECRET-SENTINEL-5', revealed: false }),
      pin({ id: 'p4', label: 'Gate', page: { area: 'notes', path: 'SECRET-SENTINEL-6.md' } }),
    ],
  }
  const other = { ...newMap('SECRET-SENTINEL-other-map', image, 'm2'), tokens: [tok({ label: 'SECRET-SENTINEL-other-token' })] }
  return {
    encounters: [{ id: 'e', name: 'SECRET-SENTINEL-10', enemies: [fighter({ name: 'SECRET-SENTINEL-10b' })] }],
    tables: [{ id: 't', name: 'SECRET-SENTINEL-table', text: 'SECRET-SENTINEL-table' }],
    scenes: [],
    quests: [{ id: 'q', title: 'Q', status: 'active', revealed: true, text: 'Q', dmNotes: 'SECRET-SENTINEL-8' }],
    maps: [shown, other],
    handouts: [{ id: 'h', title: 'SECRET-SENTINEL-handout', text: 'SECRET-SENTINEL-handout', image: null }],
    screen: screen({ show: { kind: 'map', id: 'SECRET-SENTINEL-id' } }),
  }
}

const rows: InitiativeInput = {
  round: 2,
  rows: [{ name: 'Test Rogue', enemy: false, current: true }, { name: 'Test Goblin 1', enemy: true, current: false }],
}

describe('screenView', () => {
  it('never contains DM-only text', () => {
    const view = screenView(sentinelPrep(), null)
    const json = JSON.stringify(view)
    expect(json).not.toContain('SECRET-SENTINEL')
    expect(json).toContain('Visible Hero')
    expect(json).toContain('Old Well')
    expect(json).toContain('Gate')
    expect(view.show.kind).toBe('map')
    if (view.show.kind !== 'map') return
    expect(view.show.map.tokens.map((t) => t.id)).toEqual(['a'])
    expect(view.show.map.templates.map((t) => t.id)).toEqual(['shown'])
    expect(view.show.map.pins.map((p) => p.id)).toEqual(['p1', 'p4'])
    expect(Object.keys(view.show.map.tokens[0]).sort()).toEqual(['col', 'color', 'id', 'label', 'row', 'size'])
    expect(Object.keys(view.show.map.pins[0]).sort()).toEqual(['id', 'label', 'x', 'y'])
    const fog = atob(view.show.map.fog!)
    expect(fog.length).toBe(188)
    expect(fog.charCodeAt(187)).toBe(0) // pad bits zeroed (no cell in the last byte is revealed)
  })

  it('sends only the revealed fog bits, and no fog when fog is off', () => {
    const m = setRevealed(newMap('M', image, 'm'), { col: 0, row: 0 }, { col: 0, row: 0 }, true)
    const junk = btoa(atob(m.fog.cells) + 'SECRET') // bytes past the grid
    const pub = publicMap({ ...m, fog: { on: true, cells: junk } })
    expect(JSON.stringify(pub)).not.toContain(junk)
    expect(atob(pub!.fog!).length).toBe(Math.ceil((50 * 30) / 8))
    expect(atob(pub!.fog!).charCodeAt(0)).toBe(1)
    expect(publicMap({ ...m, fog: { on: false, cells: m.fog.cells } })!.fog).toBeNull()
    expect(publicMap(newMap('M', image, 'm'))!.fog).toBe('')
    expect(publicMap(revealAll(newMap('M', image, 'm'), false))!.fog).toBe('')
    // all revealed: the last byte holds 4 cells, so only its low 4 bits are set
    expect(atob(publicMap(revealAll(newMap('M', image, 'm'), true))!.fog!).charCodeAt(187)).toBe(0x0f)
  })

  it("enemies are 'Enemy' unless enemyNames", () => {
    const prep: DmPrep = { encounters: [], tables: [], scenes: [], screen: screen({ initiative: true }) }
    const v = screenView(prep, rows)
    expect(v.initiative).toEqual({ round: 2, rows: [{ name: 'Test Rogue', current: true }, { name: 'Enemy', current: false }] })
    const named = screenView({ ...prep, screen: screen({ initiative: true, enemyNames: true }) }, rows)
    expect(named.initiative!.rows.map((r) => r.name)).toEqual(['Test Rogue', 'Test Goblin 1'])
    expect(Object.keys(named.initiative!.rows[1]).sort()).toEqual(['current', 'name'])
  })

  it('initiative is null when the box is off or no list was sent', () => {
    const base: DmPrep = { encounters: [], tables: [], scenes: [] }
    expect(screenView({ ...base, screen: screen({ initiative: false }) }, rows).initiative).toBeNull()
    expect(screenView({ ...base, screen: screen({ initiative: true }) }, null).initiative).toBeNull()
    expect(screenView(base, rows)).toEqual({ initiative: null, show: { kind: 'blank' } })
  })

  it('a shown map or handout that was deleted shows blank', () => {
    const base: DmPrep = { encounters: [], tables: [], scenes: [], handouts: [] }
    expect(screenView({ ...base, screen: screen({ show: { kind: 'handout', id: 'gone' } }) }, null).show).toEqual({ kind: 'blank' })
    expect(screenView({ ...base, screen: screen({ show: { kind: 'map', id: 'gone' } }) }, null).show).toEqual({ kind: 'blank' })
  })

  it('an image name that is not a stored hash name is never sent', () => {
    const bad = { id: '../SECRET-SENTINEL.png', width: 10, height: 10 }
    const prep: DmPrep = {
      encounters: [], tables: [], scenes: [],
      maps: [newMap('M', bad, 'm')],
      handouts: [{ id: 'h', title: 'T', text: '', image: bad }],
      screen: screen({ show: { kind: 'map', id: 'm' } }),
    }
    expect(screenView(prep, null).show).toEqual({ kind: 'blank' })
    expect(screenView({ ...prep, screen: screen({ show: { kind: 'handout', id: 'h' } }) }, null).show)
      .toEqual({ kind: 'handout', title: 'T', text: '', image: null })
  })

  it('a shown handout carries its title, text and image ref', () => {
    const h = { id: 'h1', title: 'A Letter', text: 'Meet at dawn.', image, extra: 'SECRET-SENTINEL' }
    const prep: DmPrep = { encounters: [], tables: [], scenes: [], handouts: [h], screen: screen({ show: { kind: 'handout', id: 'h1' } }) }
    const v = screenView(prep, null)
    expect(v.show).toEqual({ kind: 'handout', title: 'A Letter', text: 'Meet at dawn.', image })
    expect(JSON.stringify(v)).not.toContain('SECRET-SENTINEL')
  })
})

describe('screenInitiative', () => {
  it('keeps combatants with initiative and enemies still standing; current follows turn', () => {
    const state: EncounterState = {
      round: 3,
      turn: 0,
      combatants: [
        fighter({ id: '1', name: 'Test Rogue', player: true, initiative: 12 }),
        fighter({ id: '2', name: 'Test Goblin 1', initiative: 18, hp: 0 }),
        fighter({ id: '3', name: 'Test Goblin 2', initiative: null }),
      ],
    }
    // turn order: Goblin 1 (18), Rogue (12), Goblin 2 (none)
    expect(screenInitiative(state)).toEqual({ round: 3, rows: [{ name: 'Test Rogue', enemy: false, current: false }] })
    expect(screenInitiative({ ...state, turn: 1 }).rows[0].current).toBe(true)
  })
})

describe('parseInitiative', () => {
  it('checks every field and builds a new object', () => {
    const row = { name: 'A', enemy: false, current: false }
    expect(parseInitiative({ round: 1, rows: Array(61).fill(row) })).toBeNull()
    expect(parseInitiative({ round: 1, rows: Array(60).fill(row) })!.rows).toHaveLength(60)
    expect(parseInitiative({ round: 1.5, rows: [] })).toBeNull()
    expect(parseInitiative({ round: 10000, rows: [] })).toBeNull()
    expect(parseInitiative({ round: 1, rows: [{ ...row, enemy: 'no' }] })).toBeNull()
    expect(parseInitiative({ round: 1, rows: [{ ...row, name: 'x'.repeat(101) }] })).toBeNull()
    expect(parseInitiative(null)).toBeNull()
    expect(parseInitiative({ round: 1, rows: [{ ...row, name: 'Bad\u0000Name' }] })!.rows[0].name).toBe('BadName')
    expect(parseInitiative({ round: 1, extra: 1, rows: [{ ...row, hp: 7 }] })).toEqual({ round: 1, rows: [row] })
  })
})
