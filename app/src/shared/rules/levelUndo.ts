// Undoing a level up: applyLevelUp saves the parts it changes, and this puts them back.
// Everything else (inventory, coins, notes, damage taken) is left as it is now.

import type { CharacterFile, LevelSnapshot } from '../schema/character'
import { endConcentration } from './casting'
import { resourceMax } from './effects'
import { hitDicePools, maxHp } from './summary'

export function snapshotBeforeLevelUp(c: CharacterFile, label: string, hpGain: number): LevelSnapshot {
  return structuredClone({
    label,
    hpGain,
    classes: c.manualValues.classes,
    maxHp: c.manualValues.maxHp,
    proficiencyBonus: c.manualValues.proficiencyBonus,
    customEffects: c.customEffects,
    spells: c.spells,
    abilityScores: c.abilityScores,
    proficiencies: c.proficiencies,
    slotsMax: c.spellcasting.slotsMax,
    levelCount: c.levels.length
  })
}

// Returns a new character with the newest level up taken back, or null if there is none to undo.
export function undoLevelUp(character: CharacterFile): CharacterFile | null {
  if (!character.levelUndo?.length) return null
  const c = structuredClone(character)
  // The emptied list is kept, not deleted, so that copying the result over the old character clears it.
  const s = c.levelUndo!.pop()!
  c.manualValues.classes = s.classes
  c.manualValues.maxHp = s.maxHp
  c.manualValues.proficiencyBonus = s.proficiencyBonus
  c.customEffects = s.customEffects
  c.spells = s.spells
  c.abilityScores = s.abilityScores
  c.proficiencies = s.proficiencies
  c.spellcasting.slotsMax = s.slotsMax
  c.levels = c.levels.slice(0, s.levelCount)

  // What has been used in play stays used, as far as the smaller totals allow.
  for (const e of c.customEffects) {
    const now = character.customEffects.find((x) => x.id === e.id)?.uses
    if (e.uses && now) e.uses.used = Math.min(now.used, resourceMax(c, e))
  }
  c.state.spellSlotsUsed = c.state.spellSlotsUsed.map((used, i) => Math.min(used, s.slotsMax[i] ?? 0))
  for (const pool of hitDicePools(c)) {
    if (pool.used > pool.total) c.state.hitDiceUsed[`d${pool.die}`] = pool.total
  }
  c.state.hpCurrent = Math.max(0, Math.min(c.state.hpCurrent - s.hpGain, maxHp(c) || Infinity))
  const focus = c.state.concentration
  if (focus && !c.spells.some((x) => x.id === focus.spellEntryId)) endConcentration(c)
  return c
}
