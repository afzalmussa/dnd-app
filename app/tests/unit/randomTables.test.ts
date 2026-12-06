import { describe, expect, it } from 'vitest'
import { parseTable, rowFor } from '../../src/shared/rules/randomTables'

describe('random tables', () => {
  it('reads numbers and ranges, with Windows line endings and blank lines', () => {
    expect(parseTable('1-3 A\r\n4 B\r\n\r\n5–6: C')).toEqual({
      rows: [{ from: 1, to: 3, text: 'A' }, { from: 4, to: 4, text: 'B' }, { from: 5, to: 6, text: 'C' }], die: 'd6', problems: []
    })
  })

  it('numbers plain lines from 1, even ones that start with dice', () => {
    const t = parseTable('X\nY\nZ\n2d6 wolves')
    expect(t.rows.map((r) => [r.from, r.to, r.text])).toEqual([[1, 1, 'X'], [2, 2, 'Y'], [3, 3, 'Z'], [4, 4, '2d6 wolves']])
    expect(t.die).toBe('d4')
    expect(t.problems).toEqual([])
  })

  it('reads 00 as 100', () => {
    const t = parseTable('01–50 a\n51-99. b\n00) c')
    expect(t.die).toBe('d100')
    expect(t.problems).toEqual([])
    expect(rowFor(t.rows, 100)?.text).toBe('c')
    expect(parseTable('1-95 a\n96—00 b').die).toBe('d100')
  })

  it('names the range for a table that is not one die', () => {
    expect(parseTable('2 a\n3-12 b').die).toBe('2–12')
  })

  it('lists gaps, overlaps and backwards ranges by number', () => {
    expect(parseTable('1-2 a\n4-6 b').problems).toEqual(['No row for 3'])
    expect(parseTable('1-3 a\n3-6 b').problems).toEqual(['More than one row for 3'])
    expect(parseTable('1-2 a\n6 b').problems).toEqual(['No row for 3–5'])
    expect(parseTable('1-6 a\n2-3 b\n7 c').problems).toEqual(['More than one row for 2–3'])
    expect(parseTable('1 a\n3-2 b').problems).toEqual(['Backwards range: 3–2'])
  })

  it('names lines without a number in a numbered table', () => {
    const t = parseTable('1 a\nstray\n2 b')
    expect(t.rows).toHaveLength(2)
    expect(t.problems).toEqual(['No number on: stray'])
  })

  it('gives no row for a number outside the table, or for empty text', () => {
    expect(rowFor(parseTable('1-6 a').rows, 7)).toBeNull()
    expect(parseTable(' \r\n')).toEqual({ rows: [], die: '', problems: [] })
    expect(rowFor([], 1)).toBeNull()
  })
})
