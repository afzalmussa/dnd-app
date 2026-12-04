// Casting a spell (spell slots) and concentration.
// castSpell and endConcentration change the character passed in (the UI passes a copy).
//
// 2024 rules: cantrips and Ritual castings use no slot; a spell can use a slot of its level or higher.
// One concentration spell at a time; damage forces a save, and 0 Hit Points ends it.

import type { CharacterFile } from '../schema/character'

export const ORDINALS = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th']

export function slotsLeft(c: CharacterFile, level: number): number {
  return Math.max(0, (c.spellcasting.slotsMax[level - 1] ?? 0) - (c.state.spellSlotsUsed[level - 1] ?? 0))
}

export function slotOptions(c: CharacterFile, spellLevel: number): number[] {
  return [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((level) => level >= spellLevel && slotsLeft(c, level) > 0)
}

export type CastResult = { ok: true; message: string } | { ok: false; reason: string }

export function castSpell(c: CharacterFile, spellEntryId: string, how: number | 'ritual' | 'cantrip'): CastResult {
  const spell = c.spells.find((s) => s.id === spellEntryId)
  if (!spell) return { ok: false, reason: 'That spell is not on the sheet.' }
  let used: string
  if (how === 'cantrip') {
    if (spell.level !== 0) return { ok: false, reason: `${spell.name} is not a cantrip.` }
    used = 'as a cantrip'
  } else if (how === 'ritual') {
    if (!spell.details?.ritual) return { ok: false, reason: `${spell.name} cannot be cast as a ritual.` }
    used = 'as a ritual (no slot)'
  } else {
    if (spell.level === 0 || !slotOptions(c, spell.level).includes(how)) {
      return { ok: false, reason: `No ${ORDINALS[how]} level slot can be used for ${spell.name}.` }
    }
    c.state.spellSlotsUsed[how - 1] = (c.state.spellSlotsUsed[how - 1] ?? 0) + 1
    used = `with a ${ORDINALS[how]} level slot`
  }
  let message = `Cast ${spell.name} ${used}.`
  if (spell.details?.concentration) {
    const old = c.state.concentration
    if (old && old.spellEntryId !== spell.id) message += ` Concentration on ${old.name} ended.`
    c.state.concentration = { spellEntryId: spell.id, name: spell.name }
    message += ' Concentrating.'
  }
  return { ok: true, message }
}

export function concentrationDC(damage: number): number {
  return Math.min(30, Math.max(10, Math.floor(damage / 2)))
}

export function endConcentration(c: CharacterFile): void {
  c.state.concentration = null
}
