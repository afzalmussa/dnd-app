// Item charges and the attunement limit.
// regainCharges changes the character passed in (the UI passes a copy).

import { attunedCount } from './inventory'
import type { CharacterFile, InventoryItem } from '../schema/character'

export const MAX_ATTUNED = 3

export function canAttune(c: CharacterFile, itemRowId: string): boolean {
  return !!c.inventory.find((i) => i.id === itemRowId)?.attuned || attunedCount(c) < MAX_ATTUNED
}

// Items with spent charges that come back on this rest. A long rest also counts as a short rest.
export function itemsToRecharge(c: CharacterFile, rest: 'short' | 'long'): InventoryItem[] {
  return c.inventory.filter((i) => i.charges && i.charges.used > 0 && (i.charges.resetOn === 'short' || (rest === 'long' && i.charges.resetOn === 'long')))
}

// The amount is what the player rolled at the table; null means all of them.
export function regainCharges(c: CharacterFile, itemRowId: string, amount: number | null): void {
  const charges = c.inventory.find((i) => i.id === itemRowId)?.charges
  if (!charges || (amount !== null && amount < 0)) return
  charges.used = amount === null ? 0 : Math.max(0, Math.min(charges.used, charges.max) - Math.floor(amount))
}

// The printed number of charges in an item's text. A rolled count ("1d8 + 1 charges") gives null.
export function chargesInText(text: string): number | null {
  const match = /\b(?:has|have|starts with|of its)\s+(\d+)\s+charges\b/i.exec(text)
  return match ? Number(match[1]) || null : null
}
