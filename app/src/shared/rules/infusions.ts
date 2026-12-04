// Artificer infusions: which are known, and which inventory items hold one.
// setInfused and removeItem change the character passed in (the UI passes a copy).

import type { InfusionInfo } from '../api'
import type { CharacterFile } from '../schema/character'
import type { ClassData } from './levelUp'
import { characterClasses } from './spellPrep'

export function infusionLimits(c: CharacterFile, artificer: ClassData | undefined): { known: number; infused: number } {
  const columns = artificer && characterClasses(c, [artificer])[0]?.row?.columns
  return { known: Number(columns?.['Infusions Known'] ?? 0), infused: Number(columns?.['Infused Items'] ?? 0) }
}

// An infusion counts as in use only while its item is still in the inventory.
export function infusedCount(c: CharacterFile): number {
  return (c.infusions ?? []).filter((x) => c.inventory.some((i) => i.id === x.itemRowId)).length
}

export function learnableInfusions(c: CharacterFile, all: InfusionInfo[], level: number, knownLimit: number): InfusionInfo[] {
  const known = c.infusions ?? []
  if (known.length >= knownLimit) return []
  return all.filter((i) => i.minLevel <= level && (/learn this infusion multiple times/i.test(i.text) || !known.some((k) => k.infusionId === i.id)))
}

// Infuses an item, or ends the infusion (null). False over the limit, or when the item already holds one.
export function setInfused(c: CharacterFile, id: string, itemRowId: string | null, limit: number): boolean {
  const entry = c.infusions?.find((x) => x.id === id)
  if (!entry) return false
  if (itemRowId !== null) {
    if (!c.inventory.some((i) => i.id === itemRowId) || c.infusions!.some((x) => x !== entry && x.itemRowId === itemRowId)) return false
    const moving = c.inventory.some((i) => i.id === entry.itemRowId)
    if (!moving && infusedCount(c) >= limit) return false
  }
  entry.itemRowId = itemRowId
  return true
}

export function removeItem(c: CharacterFile, itemRowId: string): void {
  c.inventory = c.inventory.filter((i) => i.id !== itemRowId)
  for (const x of c.infusions ?? []) if (x.itemRowId === itemRowId) x.itemRowId = null
}
