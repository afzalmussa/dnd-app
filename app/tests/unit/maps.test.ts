import { describe, expect, it } from 'vitest'
import {
  addPin, addTemplate, addToken, distanceFt, editPin, editTemplate, editToken, gridDims, isRevealed,
  moveToken, newMap, removePin, removeTemplate, removeToken, revealAll, setGrid, setRevealed,
  templateCells, tokenVisible, type GameMap, type Template, type Token,
} from '../../src/shared/rules/maps'

const image = { id: 'a'.repeat(64) + '.png', width: 1000, height: 600 }
const mk = () => newMap('Cave', image, 'm1')
const tok = (o: Partial<Token> = {}): Token => ({
  id: 't1', label: 'Orc', color: '#f00', size: 1, col: 0, row: 0, hidden: false, owner: null, ...o,
})
const tpl = (o: Partial<Template>): Template => ({
  id: 'x', shape: 'sphere', feet: 10, x: 5, y: 5, angle: 0, color: '#00f', shown: true, ...o,
})
const key = (cs: { col: number; row: number }[]) => cs.map((c) => `${c.col},${c.row}`).sort()

describe('maps', () => {
  it('newMap makes a 20 px grid', () => {
    const m = mk()
    expect(m.grid.size).toBe(20)
    expect(gridDims(m)).toEqual({ cols: 50, rows: 30 })
    expect(m.fog.on).toBe(true)
    expect(isRevealed(m, 0, 0)).toBe(false)
  })

  it('setRevealed reveals the rectangle in either drag direction', () => {
    const m = setRevealed(mk(), { col: 3, row: 2 }, { col: 1, row: 1 }, true)
    let n = 0
    for (let r = 0; r < 30; r++) for (let c = 0; c < 50; c++) if (isRevealed(m, c, r)) n++
    expect(n).toBe(6)
    expect(isRevealed(m, 2, 1)).toBe(true)
    expect(isRevealed(m, 4, 1)).toBe(false)
    const h = setRevealed(m, { col: 2, row: 1 }, { col: 2, row: 1 }, false)
    expect(isRevealed(h, 2, 1)).toBe(false)
    expect(isRevealed(h, 1, 1)).toBe(true)
    const clipped = setRevealed(mk(), { col: 48, row: 28 }, { col: 99, row: 99 }, true)
    expect(isRevealed(clipped, 49, 29)).toBe(true)
    expect(() => setRevealed(mk(), { col: NaN, row: -5 }, { col: 1e9, row: 2 }, true)).not.toThrow()
  })

  it('the fog bit set is base64 and round-trips', () => {
    const m = revealAll(mk(), true)
    const bytes = Uint8Array.from(atob(m.fog.cells), (ch) => ch.charCodeAt(0))
    expect(bytes.length).toBe(Math.ceil(1500 / 8))
    for (let i = 0; i < 1500; i++) expect(bytes[i >> 3] & (1 << (i & 7))).not.toBe(0)
    expect(revealAll(m, false).fog.cells).toBe('')
    expect(isRevealed(m, 49, 29)).toBe(true)
    expect(isRevealed(m, 50, 0)).toBe(false)
  })

  it('bad fog data reads as hidden and does not throw', () => {
    const m: GameMap = { ...mk(), fog: { on: true, cells: '!!not base64!!' } }
    expect(isRevealed(m, 0, 0)).toBe(false)
    expect(() => setRevealed(m, { col: 0, row: 0 }, { col: 1, row: 1 }, true)).not.toThrow()
  })

  it('does not mutate its input', () => {
    const m = mk()
    const snap = JSON.stringify(m)
    setRevealed(m, { col: 0, row: 0 }, { col: 3, row: 3 }, true)
    addToken(m, tok())
    setGrid(m, { ...m.grid, size: 25 })
    expect(JSON.stringify(m)).toBe(snap)
  })

  it('setGrid clears fog when the cell count changes', () => {
    let m = setRevealed(mk(), { col: 0, row: 0 }, { col: 3, row: 3 }, true)
    m = addToken(m, tok({ col: 45 }))
    const g = setGrid(m, { ...m.grid, size: 25 })!
    expect(g.fog.cells).toBe('')
    expect(g.tokens[0].col).toBe(39)
    const same = setGrid(m, { ...m.grid, show: false })!
    expect(same.fog.cells).toBe(m.fog.cells)
    expect(same.grid.show).toBe(false)
    expect(setGrid(m, { ...m.grid, size: 7 })).toBeNull()
    expect(setGrid(m, { ...m.grid, size: 8 })).not.toBeNull()
    const wide = newMap('w', { ...image, width: 2000 }, 'w')
    expect(setGrid(wide, { ...wide.grid, size: 8 })).toBeNull()
  })

  it('setGrid clears fog when only the offset or the size changes, counts staying the same', () => {
    const m = setRevealed(mk(), { col: 0, row: 0 }, { col: 3, row: 3 }, true)
    const off = setGrid(m, { ...m.grid, offsetX: 5 })!
    expect(gridDims(off)).toEqual(gridDims(m))
    expect(off.fog.cells).toBe('')
    const size = setGrid(m, { ...m.grid, size: 20.1 })!
    expect(gridDims(size)).toEqual(gridDims(m))
    expect(size.fog.cells).toBe('')
  })

  it('setGrid checks offsets, size ceiling and junk', () => {
    const m = mk()
    expect(setGrid(m, { ...m.grid, offsetX: 20 })).not.toBeNull()
    expect(setGrid(m, { ...m.grid, offsetX: 21 })).toBeNull()
    expect(setGrid(m, { ...m.grid, offsetY: -1 })).toBeNull()
    expect(setGrid(m, { ...m.grid, size: 1001 })).toBeNull()
    expect(setGrid(m, { ...m.grid, size: NaN })).toBeNull()
    expect(setGrid(m, { ...m.grid, feet: 0 })).toBeNull()
    expect(setGrid(m, { ...m.grid, size: 1000 })).not.toBeNull()
    expect(setGrid(m, { ...m.grid, size: 8 })).not.toBeNull() // 125 x 75
  })

  it('moveToken clamps and keeps identity', () => {
    const m = addToken(mk(), tok({ size: 2 }))
    const a = moveToken(m, 't1', 60, -3)
    expect(a.tokens[0]).toMatchObject({ col: 48, row: 0 })
    expect(moveToken(m, 'nope', 1, 1)).toBe(m)
    expect(moveToken(m, 't1', 0, 0)).toBe(m)
    expect(moveToken(m, 't1', NaN, 0)).toBe(m)
    const b = moveToken(m, 't1', 5.4, 2.6)
    expect(b.tokens[0]).toMatchObject({ col: 5, row: 3 })
    expect(m.tokens[0]).toMatchObject({ col: 0, row: 0 })
  })

  it('token add, edit and remove', () => {
    let m = addToken(mk(), tok({ col: 49, row: 29 }))
    m = editToken(m, 't1', { label: 'Big', size: 4 })
    expect(m.tokens[0]).toMatchObject({ label: 'Big', size: 4, col: 46, row: 26 })
    expect(editToken(m, 'zz', { label: 'x' }).tokens).toEqual(m.tokens)
    expect(removeToken(m, 't1').tokens).toEqual([])
  })

  it('tokenVisible', () => {
    const m = mk()
    expect(tokenVisible(m, tok({ hidden: true }))).toBe(false)
    const big = tok({ size: 2, col: 4, row: 4 })
    expect(tokenVisible(m, big)).toBe(false)
    const r = setRevealed(m, { col: 5, row: 5 }, { col: 5, row: 5 }, true)
    expect(tokenVisible(r, big)).toBe(true)
    expect(tokenVisible({ ...m, fog: { on: false, cells: '' } }, big)).toBe(true)
    expect(tokenVisible({ ...m, fog: { on: false, cells: '' } }, tok({ hidden: true }))).toBe(false)
  })

  it('distanceFt counts diagonals as 5 feet', () => {
    const m = mk()
    expect(distanceFt(m, { col: 0, row: 0 }, { col: 3, row: 4 })).toBe(20)
    expect(distanceFt({ ...m, grid: { ...m.grid, feet: 10 } }, { col: 0, row: 0 }, { col: 3, row: 4 })).toBe(40)
  })

  it('templateCells', () => {
    const m = mk()
    expect(templateCells(m, tpl({})).length).toBe(12)
    expect(key(templateCells(m, tpl({ shape: 'cube' })))).toEqual(['5,4', '5,5', '6,4', '6,5'])
    expect(key(templateCells(m, tpl({ shape: 'cube', angle: 80 })))).toEqual(key(templateCells(m, tpl({ shape: 'cube', angle: 90 }))))
    expect(key(templateCells(m, tpl({ shape: 'cube', angle: 90 })))).toEqual(['4,5', '4,6', '5,5', '5,6'])
    const line = templateCells(m, tpl({ shape: 'line', feet: 30, y: 5.5 }))
    expect(line.length).toBe(6)
    expect(line.every((c) => c.row === 5)).toBe(true)
    expect(key(templateCells(m, tpl({ shape: 'cone', feet: 15 })))).toEqual(['6,4', '6,5', '7,4', '7,5'])
    const corner = templateCells(m, tpl({ x: 0, y: 0 }))
    expect(corner.length).toBe(3)
    expect(corner.every((c) => c.col >= 0 && c.row >= 0)).toBe(true)
    expect(templateCells(m, tpl({ feet: 0 }))).toEqual([])
    expect(templateCells(m, tpl({ x: NaN }))).toEqual([])
  })

  it('pins and templates add, edit, remove', () => {
    let m = addPin(mk(), { id: 'p', x: 0.5, y: 0.5, label: 'Door', page: null, revealed: false })
    m = editPin(m, 'p', { revealed: true, id: 'evil' } as never)
    expect(m.pins[0]).toMatchObject({ id: 'p', revealed: true })
    expect(removePin(m, 'p').pins).toEqual([])
    m = addTemplate(m, tpl({ id: 'x' }))
    m = editTemplate(m, 'x', { shown: false })
    expect(m.templates[0].shown).toBe(false)
    expect(removeTemplate(m, 'x').templates).toEqual([])
  })
})
