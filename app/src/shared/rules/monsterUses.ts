// Limited abilities: legendary actions, N/Day and Recharge, read from the stat block, and what a combatant has used.
// The app never rolls: the DM rolls the recharge die and says so.

import type { Combatant, EncounterState, MonsterStats } from './encounter'

export interface MonsterUse { key: string; label: string; kind: 'legendary' | 'perDay' | 'recharge'; max: number; recharge: string | null }

const AFTER_REST = 'after a Short or Long Rest'

// Homebrew written as raw JSON may lack sections, names or text.
const entries = (m: MonsterStats) => Object.values(m.sections ?? {}).flat()

export function hasLair(m: MonsterStats): boolean {
  return entries(m).some((e) => /\bin Lair\b/i.test(`${e.name} ${e.text}`))
}

export function monsterUses(m: MonsterStats, inLair: boolean): MonsterUse[] {
  const uses: MonsterUse[] = []
  const pick = (normal: string, lair: string | undefined) => Number(inLair && lair ? lair : normal)
  for (const e of m.sections?.legendaryActions ?? []) {
    const n = `${e.name} ${e.text}`.match(/Legendary Action Uses:\s*(\d+)(?:\s*\((\d+) in Lair\))?/i)
    if (n) { uses.push({ key: 'legendary', label: 'Legendary', kind: 'legendary', max: pick(n[1], n[2]), recharge: null }); break }
  }
  for (const { name = '' } of entries(m)) {
    // Only the note in brackets counts: the import has rules text with names like "Recharge X–Y".
    const note = name.match(/\s*\([^()]*(?:\/Day|Recharge)[^()]*\)/i)?.[0]
    if (!note) continue
    const label = name.replace(note, '')
    const day = note.match(/(\d+)\/Day(?:, or (\d+)\/Day in Lair)?/i)
    if (day) uses.push({ key: name, label, kind: 'perDay', max: pick(day[1], day[2]), recharge: null })
    const re = note.match(/Recharge (?:(\d)(?:\s*[–—-]\s*(\d))?|after a Short or Long Rest)/i)
    if (re) uses.push({ key: name, label, kind: 'recharge', max: 1, recharge: re[1] ? (re[2] ? `${re[1]}–${re[2]}` : re[1]) : AFTER_REST })
  }
  return uses
}

export const rollsToRecharge = (u: MonsterUse): boolean => u.kind === 'recharge' && u.recharge !== AFTER_REST

function update(state: EncounterState, id: string, apply: (c: Combatant) => Partial<Combatant>): EncounterState {
  return { ...state, combatants: state.combatants.map((c) => (c.id === id ? { ...c, ...apply(c) } : c)) }
}

export function spendUse(state: EncounterState, id: string, key: string, max: number): EncounterState {
  return update(state, id, (c) => ({ used: { ...c.used, [key]: Math.min(max, (c.used?.[key] ?? 0) + 1) } }))
}

// max: leaving the lair can leave more spent than there are now; one click must still give one back.
export function returnUse(state: EncounterState, id: string, key: string, max = Infinity): EncounterState {
  return update(state, id, (c) => ({ used: { ...c.used, [key]: Math.max(0, Math.min(max, c.used?.[key] ?? 0) - 1) } }))
}

export function markSpent(state: EncounterState, id: string, key: string): EncounterState {
  return update(state, id, (c) => ({ spent: [...(c.spent ?? []).filter((k) => k !== key), key] }))
}

export function recharge(state: EncounterState, id: string, key: string): EncounterState {
  return update(state, id, (c) => ({ spent: (c.spent ?? []).filter((k) => k !== key) }))
}

export function setInLair(state: EncounterState, id: string, on: boolean): EncounterState {
  return update(state, id, () => ({ inLair: on }))
}
