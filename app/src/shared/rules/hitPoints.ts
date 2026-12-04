// Damage, healing and temporary hit points.
// These functions change the character passed in. The UI always passes a copy,
// so the original is never changed by accident.

import type { CharacterFile } from '../schema/character'
import { endConcentration } from './casting'

// Temporary HP soaks damage first; the rest comes off current HP, which stops at 0.
export function applyDamage(character: CharacterFile, amount: number): void {
  if (amount <= 0) return
  const state = character.state
  const fromTemp = Math.min(state.tempHp, amount)
  state.tempHp -= fromTemp
  if (state.tempHp === 0) state.tempHpExpires = null
  state.hpCurrent = Math.max(0, state.hpCurrent - (amount - fromTemp))
  if (state.hpCurrent === 0) endConcentration(character)
}

// Healing can't go above max HP. Getting up from 0 clears death saves.
export function applyHealing(character: CharacterFile, amount: number, maxHp: number): void {
  if (amount <= 0) return
  const state = character.state
  if (state.hpCurrent === 0) state.deathSaves = { successes: 0, failures: 0 }
  state.hpCurrent = Math.min(maxHp, state.hpCurrent + amount)
}

// Temporary HP don't add together: you keep whichever is higher.
export function gainTempHp(character: CharacterFile, amount: number): void {
  if (amount > character.state.tempHp) {
    character.state.tempHp = amount
    character.state.tempHpExpires = null
  }
}

// A death saving throw rolled at the table (2024 rules): a natural 1 is two failures,
// a natural 20 puts you back on your feet with 1 HP.
export function deathSaveResult(c: CharacterFile, result: 'success' | 'failure' | 'nat20' | 'nat1'): void {
  if (result === 'nat20') {
    c.state.hpCurrent = 1
    c.state.deathSaves = { successes: 0, failures: 0 }
    return
  }
  const saves = c.state.deathSaves
  if (result === 'success') saves.successes = Math.min(3, saves.successes + 1)
  else saves.failures = Math.min(3, saves.failures + (result === 'nat1' ? 2 : 1))
}
