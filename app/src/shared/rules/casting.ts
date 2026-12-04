// Casting a spell (spell slots) and concentration.
// castSpell and endConcentration change the character passed in (the UI passes a copy).
//
// 2024 rules: cantrips and Ritual castings use no slot; a spell can use a slot of its level or higher.
// One concentration spell at a time; damage forces a save, and 0 Hit Points ends it.

import type { CharacterFile, ManualClass } from '../schema/character'
import type { ProgressionRow, RulesData } from './levelUp'

export const ORDINALS = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th']

export function slotsLeft(c: CharacterFile, level: number): number {
  return Math.max(0, (c.spellcasting.slotsMax[level - 1] ?? 0) - (c.state.spellSlotsUsed[level - 1] ?? 0))
}

export function slotOptions(c: CharacterFile, spellLevel: number): number[] {
  return [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((level) => level >= spellLevel && slotsLeft(c, level) > 0)
}

// The Pact Magic slots a class table row gives (the "Spell Slots" and "Slot Level" columns), else null.
export function pactSlots(row: ProgressionRow | undefined): number[] | null {
  const count = row?.columns['Spell Slots']
  if (!row || row.spellSlots || typeof count !== 'number') return null
  const level = row.columns['Slot Level']
  const at = typeof level === 'number' ? level : 1 // the level 1 row prints none
  return Array.from({ length: 9 }, (_, i) => (i === at - 1 ? count : 0))
}

// True when Warlock is the character's only spellcasting class. A class missing from the book data counts as a caster.
export function pactOnly(classes: ManualClass[], data?: Pick<RulesData, 'classes' | 'multiclass'>): boolean {
  const mine = classes.filter((c) => c.level > 0 && c.name.trim()) // a blank row is not a class
  const third = data?.multiclass?.casterLevelRule.third?.subclasses ?? []
  const isWarlock = (name: string) => name.toLowerCase() === 'warlock'
  return mine.some((c) => isWarlock(c.name)) && mine.every((c) => {
    if (isWarlock(c.name)) return true
    const cls = data?.classes.find((k) => k.name.toLowerCase() === c.name.toLowerCase())
    return !!cls && !cls.progression.some((r) => r.spellSlots) && !third.some((s) => s.toLowerCase() === c.subclass.toLowerCase())
  })
}

// Pact slots share one level, which rises with the Warlock (and falls on undo): used slots move with them.
export function movePactUsed(used: number[], from: number[], to: number[], way: 'up' | 'down'): void {
  const only = (a: number[]) => (a.filter((n) => n > 0).length === 1 ? a.findIndex((n) => n > 0) : -1)
  const i = only(from)
  const j = only(to)
  if (i < 0 || j < 0 || (way === 'up' ? j <= i : j >= i)) return
  used[j] = Math.min(used[i] ?? 0, to[j])
  used[i] = 0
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
