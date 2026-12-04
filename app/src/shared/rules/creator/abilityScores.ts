// Ability scores for a new character: standard array, point buy or typed rolls, then the background increases.

import { ABILITIES } from '../../coreRules'
import type { Ability } from '../../schema/character'
import { MAX_ABILITY_SCORE } from '../levelUp'

export type ScoreMethod = 'standard' | 'pointBuy' | 'rolled'

export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8]
export const POINT_BUDGET = 27
export const POINT_COST: Record<number, number> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 }

export function pointsSpent(scores: Record<Ability, number>): number {
  return ABILITIES.reduce((total, a) => total + (POINT_COST[scores[a.id]] ?? 0), 0)
}

const sameNumbers = (a: number[], b: number[]) => String([...a].sort((x, y) => x - y)) === String([...b].sort((x, y) => x - y))

export function scoreProblems(method: ScoreMethod, scores: Partial<Record<Ability, number>>, rolls: number[] = []): string[] {
  if (method === 'rolled' && !(rolls.length === 6 && rolls.every((r) => Number.isInteger(r) && r >= 3 && r <= 18))) {
    return ['Type six rolled totals, each a whole number from 3 to 18.']
  }
  if (ABILITIES.some((a) => scores[a.id] === undefined)) return ['Give every ability a score.']
  const full = scores as Record<Ability, number>
  const values = ABILITIES.map((a) => full[a.id])
  if (method === 'standard') return sameNumbers(values, STANDARD_ARRAY) ? [] : ['Use each of 15, 14, 13, 12, 10 and 8 exactly once.']
  if (method === 'rolled') return sameNumbers(values, rolls) ? [] : ['Assign each rolled total to exactly one ability.']
  if (!values.every((v) => v in POINT_COST)) return ['Point buy scores must be whole numbers from 8 to 15.']
  const spent = pointsSpent(full)
  return spent > POINT_BUDGET ? [`These scores cost ${spent} points. You have ${POINT_BUDGET}.`] : []
}

export function withIncreases(base: Record<Ability, number>, inc: Partial<Record<Ability, number>>): Record<Ability, number> {
  const result = { ...base }
  for (const { id } of ABILITIES) result[id] = Math.min(MAX_ABILITY_SCORE, base[id] + (inc[id] ?? 0))
  return result
}

// An empty `allowed` means any ability: legacy backgrounds name none.
export function increaseProblems(inc: Partial<Record<Ability, number>>, allowed: Ability[]): string[] {
  const raised = ABILITIES.filter((a) => inc[a.id])
  const shape = String(raised.map((a) => inc[a.id]).sort())
  if (shape !== '1,2' && shape !== '1,1,1') return ['Raise one ability by 2 and another by 1, or three abilities by 1 each.']
  return raised.filter((a) => allowed.length > 0 && !allowed.includes(a.id)).map((a) => `Your background cannot raise ${a.name}.`)
}
