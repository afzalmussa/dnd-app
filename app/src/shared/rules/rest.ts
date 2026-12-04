// Short and long rests.
// These functions change the character passed in (the UI passes a copy).
//
// Checked against the 2024 PHB Rules Glossary (Short Rest, Long Rest) and chapter 1
// (Temporary Hit Points):
//   - Spending a Hit Point Die heals the roll + Con modifier, minimum 1 Hit Point.
//   - A Long Rest restores all lost HP and all spent Hit Point Dice.
//   - Temporary HP last until depleted or a Long Rest ends them.
//   - A Long Rest reduces Exhaustion by 1.

import { mod } from './abilities'
import { endConcentration, pactOnly } from './casting'
import { wildShapeEffects } from './companions'
import type { RulesData } from './levelUp'
import { hitDicePools } from './summary'
import type { CharacterFile } from '../schema/character'
import type { RestType } from '../schema/effects'

// Returns the HP regained, or null if no dice of that size are left.
export function spendHitDie(character: CharacterFile, die: number, roll: number, maxHp: number): number | null {
  const pool = hitDicePools(character).find((p) => p.die === die)
  if (!pool || pool.used >= pool.total) return null
  const key = `d${die}`
  character.state.hitDiceUsed[key] = (character.state.hitDiceUsed[key] ?? 0) + 1
  const regained = Math.max(1, roll + mod(character, 'con')) // 2024: minimum of 1 Hit Point
  const before = character.state.hpCurrent
  character.state.hpCurrent = Math.min(maxHp, before + regained)
  return character.state.hpCurrent - before
}

// Resets use counters and ends effects that last "until the next rest".
// A long rest also counts as a short rest for this purpose.
function resetForRest(character: CharacterFile, rest: RestType): void {
  for (const effect of character.customEffects) {
    if (effect.uses && (effect.uses.resetOn === 'short' || (rest === 'long' && effect.uses.resetOn === 'long'))) {
      effect.uses.used = 0
    }
    if (effect.duration.type === 'untilRest' && (effect.duration.rest === 'short' || rest === 'long')) {
      effect.active = false
    }
  }
}

// The book data is only needed to tell whether a Warlock's other classes cast spells.
export function shortRest(character: CharacterFile, rules?: Pick<RulesData, 'classes' | 'multiclass'>): void {
  resetForRest(character, 'short')
  // Wild Shape (2024): one use back on a Short Rest, all on a Long Rest. Matched by name so older files get it too.
  const shape = wildShapeEffects(character).find((e) => e.uses?.resetOn === 'long' && e.uses.used > 0)
  if (shape) shape.uses!.used -= 1
  if (pactOnly(character.manualValues.classes, rules)) character.state.spellSlotsUsed = character.state.spellSlotsUsed.map(() => 0)
}

export function longRest(character: CharacterFile, maxHp: number): void {
  const state = character.state
  resetForRest(character, 'long')
  endConcentration(character)
  state.hpCurrent = maxHp
  state.tempHp = 0
  state.tempHpExpires = null
  state.hitDiceUsed = {}
  state.spellSlotsUsed = state.spellSlotsUsed.map(() => 0)
  state.deathSaves = { successes: 0, failures: 0 }
  state.exhaustion = Math.max(0, state.exhaustion - 1)
}
