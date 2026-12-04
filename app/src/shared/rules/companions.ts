// Companions (familiars, mounts, summoned spirits) and the Druid's Wild Shape uses (pure).

import { newId } from '../character'
import type { CharacterFile, Companion, CustomEffect } from '../schema/character'
import { resourceMax } from './effects'
import type { MonsterStats } from './encounter'

export function companionFrom(beast: MonsterStats): Companion {
  const hp = beast.hp?.average ?? 0
  return { id: newId(), name: beast.name, block: structuredClone(beast), hpMax: hp, hpCurrent: hp, conditions: [], notes: '' }
}

export function changeCompanionHp(companion: Companion, delta: number): void {
  companion.hpCurrent = Math.max(0, Math.min(companion.hpMax, companion.hpCurrent + delta))
}

// Older book imports read the 2024 PHB feature as "Order Wild Shape"; characters levelled with them keep that name.
export const isWildShape = (name: string) => /^(order )?wild shape$/i.test(name.trim())

export function wildShapeEffects(c: CharacterFile): CustomEffect[] {
  return c.customEffects.filter((e) => isWildShape(e.name))
}

// Spends one use. False, with nothing changed, when none is left or there is no counter.
export function useWildShape(c: CharacterFile): boolean {
  const effect = wildShapeEffects(c).find((e) => e.uses && e.uses.used < resourceMax(c, e))
  if (!effect) return false
  effect.uses!.used += 1
  return true
}
