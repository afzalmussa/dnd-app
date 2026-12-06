import { describe, expect, it } from 'vitest'
import { countsLevel, rateEncounter, readEncounterXp, type EncounterXpTable } from '../../src/shared/rules/difficulty'

// Made-up numbers, not from any book.
const table: EncounterXpTable = {
  ruleset: '2014',
  bands: ['Easy', 'Medium', 'Hard', 'Deadly'],
  levels: Array.from({ length: 20 }, (_, i) => [10, 20, 30, 40].map((n) => n * (i + 1))),
  multipliers: [[1, 1], [2, 1.5], [3, 2], [7, 2.5], [11, 3], [15, 4]].map(([minMonsters, x]) => ({ minMonsters, x })),
  partyEdges: { below: 0.5, above: 5 }
}
const party = [3, 3, 3, 2]

describe('rateEncounter', () => {
  it('adds up the party thresholds and multiplies by the number of enemies', () => {
    const r = rateEncounter(table, party, [100, 100, 100, 100])!
    expect(r.thresholds[0]).toEqual({ band: 'Easy', xp: 110 })
    expect(r.thresholds[3]).toEqual({ band: 'Deadly', xp: 440 })
    expect(r).toMatchObject({ total: 400, multiplier: 2, adjusted: 800, band: 'Deadly' })
  })
  it('gives no band below the first threshold', () => {
    expect(rateEncounter(table, party, [50])).toMatchObject({ multiplier: 1, adjusted: 50, band: null })
  })
  it('rates a total equal to a threshold as that band', () => {
    expect(rateEncounter(table, party, [220])!.band).toBe('Medium')
  })
  it('moves the multiplier one step for a small or large party', () => {
    expect(rateEncounter(table, [3, 3], [100])!.multiplier).toBe(1.5)
    expect(rateEncounter(table, [3, 3], Array(15).fill(10))!.multiplier).toBe(5)
    expect(rateEncounter(table, [3, 3, 3, 3, 3, 3], [100])!.multiplier).toBe(0.5)
  })
  it('does not count enemies without XP', () => {
    expect(rateEncounter(table, party, [100, 0, 0])).toMatchObject({ total: 100, multiplier: 1, adjusted: 100 })
  })
  it('does not multiply when the table has no multipliers', () => {
    expect(rateEncounter({ ...table, multipliers: null, partyEdges: null }, [3, 3], [100, 100])).toMatchObject({ multiplier: 1, adjusted: 200 })
  })
  it('gives nothing for an empty party and keeps levels inside 1 to 20', () => {
    expect(rateEncounter(table, [], [100])).toBeNull()
    expect(rateEncounter(table, [0, 25], [100])!.thresholds[0].xp).toBe(10 + 200)
  })
})

describe('party levels from odd sheets', () => {
  it('rounds a fraction and does not count a level that is no number', () => {
    const odd = [2.6, NaN, undefined, '3', Infinity] as number[]
    expect(rateEncounter(table, odd, [100])).toEqual(rateEncounter(table, [3], [100]))
    expect(rateEncounter(table, [NaN], [100])).toBeNull()
    expect(odd.map(countsLevel)).toEqual([true, false, false, false, false])
  })
})

describe('readEncounterXp', () => {
  const raw = { ...table, source: { book: 'dmg', page: 1, flags: [] as string[] } }
  const rows = table.multipliers!
  it('reads a good table, with or without multipliers', () => {
    expect(readEncounterXp(raw)).toEqual(table)
    expect(readEncounterXp({ ...raw, multipliers: null, partyEdges: null })).toEqual({ ...table, multipliers: null, partyEdges: null })
  })
  it('rejects a missing or incomplete table', () => {
    expect(readEncounterXp(null)).toBeNull()
    expect(readEncounterXp({ ...raw, levels: table.levels.slice(1) })).toBeNull()
    expect(readEncounterXp({ ...raw, levels: table.levels.map((r, i) => (i === 4 ? [1, 'x', 3, 4] : r)) })).toBeNull()
    expect(readEncounterXp({ ...raw, levels: table.levels.map((r, i) => (i === 4 ? [40, 30, 20, 10] : r)) })).toBeNull()
  })
  it('rejects a table the importer flagged', () => {
    expect(readEncounterXp({ ...raw, source: { ...raw.source, flags: ['level 2: no threshold row read'] } })).toBeNull()
  })
  it('rejects a bad multiplier list or party edges', () => {
    for (const multipliers of [undefined, [], rows.slice(0, 5), rows.slice(1).concat({ minMonsters: 20, x: 6 }), [...rows].reverse(),
      rows.map((r, i) => (i === 3 ? { ...r, x: 1 } : r)), rows.map((r, i) => (i === 3 ? { ...r, minMonsters: 3 } : r)), rows.map((r, i) => (i === 3 ? null : r))]) {
      expect(readEncounterXp({ ...raw, multipliers })).toBeNull()
    }
    expect(readEncounterXp({ ...raw, partyEdges: null })).toBeNull()
    expect(readEncounterXp({ ...raw, partyEdges: { below: 2, above: 5 } })).toBeNull()
  })
})
