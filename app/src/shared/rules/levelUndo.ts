// Undoing a level up: applyLevelUp saves the parts it changes, and this puts them back.
// Everything else (inventory, coins, notes, conditions, damage taken) is left as it is now.

import type { CharacterFile, CustomEffect, LevelSnapshot } from '../schema/character'
import { endConcentration, movePactUsed } from './casting'
import { resourceMax } from './effects'
import { hitDicePools, maxHp } from './summary'

// shortcut: the history is uncapped and not validated on load; cap or validate it if files grow large or are hand-edited.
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
    levelCount: c.levels.length,
    ...(c.creator && { perLevelHp: c.creator.perLevelHp ?? [] })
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
  // A level up only adds features and traits. Conditions, curses and boons are play state, as is whether an effect is still running.
  const isBuild = (e: CustomEffect) => e.kind === 'feature' || e.kind === 'trait'
  const play = c.customEffects.filter((e) => !isBuild(e))
  const build = s.customEffects.filter((e) => isBuild(e) && !play.some((x) => x.id === e.id))
  for (const e of build) {
    const now = character.customEffects.find((x) => x.id === e.id)
    if (!now) continue
    e.active = now.active
    e.duration = structuredClone(now.duration)
  }
  c.customEffects = [...build, ...play]
  c.spells = s.spells
  c.abilityScores = s.abilityScores
  c.proficiencies = s.proficiencies
  c.spellcasting.slotsMax = s.slotsMax
  c.levels = c.levels.slice(0, s.levelCount)
  if (c.creator && s.perLevelHp) {
    if (s.perLevelHp.length) c.creator.perLevelHp = s.perLevelHp
    else delete c.creator.perLevelHp
  }

  // What has been used in play stays used, as far as the smaller totals allow.
  for (const e of c.customEffects) {
    const now = character.customEffects.find((x) => x.id === e.id)?.uses
    if (e.uses && now) e.uses.used = Math.min(now.used, resourceMax(c, e))
  }
  movePactUsed(c.state.spellSlotsUsed, character.spellcasting.slotsMax, s.slotsMax, 'down')
  c.state.spellSlotsUsed = c.state.spellSlotsUsed.map((used, i) => Math.min(used, s.slotsMax[i] ?? 0))
  const totals = new Map(hitDicePools(c).map((p) => [p.die, p.total]))
  for (const { die, used } of hitDicePools(character)) {
    const total = totals.get(die)
    if (!total) delete c.state.hitDiceUsed[`d${die}`]
    else if (used > total) c.state.hitDiceUsed[`d${die}`] = total
  }
  c.state.hpCurrent = Math.max(0, Math.min(c.state.hpCurrent - s.hpGain, maxHp(c) || Infinity))
  const focus = c.state.concentration
  if (c.state.hpCurrent === 0 || (focus && !c.spells.some((x) => x.id === focus.spellEntryId))) endConcentration(c)
  return c
}
