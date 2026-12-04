import { describe, expect, it } from 'vitest'
import { POINT_BUDGET, increaseProblems, pointsSpent, scoreProblems, withIncreases } from '../../src/shared/rules/creator/abilityScores'
import type { Ability } from '../../src/shared/schema/character'

const scores = (str: number, dex: number, con: number, int: number, wis: number, cha: number): Record<Ability, number> => ({ str, dex, con, int, wis, cha })

describe('standard array', () => {
  it('accepts each value used once', () => {
    expect(scoreProblems('standard', scores(8, 10, 12, 13, 14, 15))).toEqual([])
  })
  it('rejects a repeated value', () => {
    expect(scoreProblems('standard', scores(15, 15, 13, 12, 10, 8))).toEqual(['Use each of 15, 14, 13, 12, 10 and 8 exactly once.'])
  })
  it('asks for every ability', () => {
    expect(scoreProblems('standard', { str: 15 })).toEqual(['Give every ability a score.'])
  })
})

describe('point buy', () => {
  it('accepts a full budget', () => {
    const full = scores(15, 15, 15, 8, 8, 8)
    expect(pointsSpent(full)).toBe(POINT_BUDGET)
    expect(scoreProblems('pointBuy', full)).toEqual([])
  })
  it('rejects one point more', () => {
    expect(scoreProblems('pointBuy', scores(15, 15, 15, 9, 8, 8))).toEqual(['These scores cost 28 points. You have 27.'])
  })
  it('rejects scores outside 8 to 15', () => {
    for (const bad of [7, 16, 10.5]) {
      expect(scoreProblems('pointBuy', scores(bad, 8, 8, 8, 8, 8))).toEqual(['Point buy scores must be whole numbers from 8 to 15.'])
    }
  })
})

describe('rolled', () => {
  const rolls = [18, 3, 11, 11, 9, 16]
  const assigned = scores(3, 9, 11, 11, 16, 18)
  it('accepts six typed rolls, each assigned once', () => {
    expect(scoreProblems('rolled', assigned, rolls)).toEqual([])
  })
  it('rejects missing, short, out of range or fractional rolls', () => {
    for (const bad of [undefined, [18, 3, 11, 11, 9], [19, 3, 11, 11, 9, 16], [2, 3, 11, 11, 9, 16], [10.5, 3, 11, 11, 9, 16]]) {
      expect(scoreProblems('rolled', assigned, bad)).toEqual(['Type six rolled totals, each a whole number from 3 to 18.'])
    }
  })
  it('rejects a roll used twice', () => {
    expect(scoreProblems('rolled', scores(18, 18, 11, 11, 9, 3), rolls)).toEqual(['Assign each rolled total to exactly one ability.'])
  })
})

describe('increases', () => {
  const allowed: Ability[] = ['str', 'dex', 'con']
  it('accepts +2/+1 and +1/+1/+1', () => {
    expect(increaseProblems({ str: 2, dex: 1 }, allowed)).toEqual([])
    expect(increaseProblems({ str: 1, dex: 1, con: 1, int: 0 }, allowed)).toEqual([])
  })
  it('rejects other shapes', () => {
    for (const bad of [{}, { str: 2, dex: 2 }, { str: 3 }, { str: 2 }, { str: 1, dex: 1 }, { str: 2, dex: 1, con: -1 }]) {
      expect(increaseProblems(bad, allowed)).toEqual(['Raise one ability by 2 and another by 1, or three abilities by 1 each.'])
    }
  })
  it('rejects an ability outside the list', () => {
    expect(increaseProblems({ str: 2, cha: 1 }, allowed)).toEqual(['Your background cannot raise Charisma.'])
  })
  it('allows any ability when the list is empty (legacy background)', () => {
    expect(increaseProblems({ int: 2, cha: 1 }, [])).toEqual([])
  })
  it('adds increases and caps at 20', () => {
    expect(withIncreases(scores(19, 14, 10, 10, 10, 10), { str: 2, dex: 1 })).toEqual(scores(20, 15, 10, 10, 10, 10))
  })
})
