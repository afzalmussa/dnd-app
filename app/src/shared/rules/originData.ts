// Turns species and background entries (imported or your own) into what the character creator reads.

import type { BackgroundInfo, SpeciesInfo } from '../api'

export function toSpeciesInfo(raw: Record<string, any>): SpeciesInfo {
  const sizes = (['Medium', 'Small'] as const).filter((s) => String(raw.size ?? '').includes(s))
  return {
    id: raw.id, name: raw.name, legacy: raw.source?.ruleset === '2014', creatureType: raw.creatureType || 'Humanoid',
    sizeOptions: sizes.length ? sizes : ['Medium'], speedFeet: parseInt(raw.speed, 10) || 30,
    darkvisionFeet: raw.darkvisionFeet, resistances: raw.resistances ?? [], spells: raw.spells ?? [], spellAbilityOptions: raw.spellAbilityOptions ?? [],
    traits: (raw.traits ?? []).map((t: any) => ({ id: t.id, name: t.name, level: t.level ?? 1, text: t.text ?? '' })),
    choices: raw.choices ?? []
  }
}

export function toBackgroundInfo(raw: Record<string, any>): BackgroundInfo {
  return {
    id: raw.id, name: raw.name, legacy: raw.source?.ruleset === '2014', abilityOptions: raw.abilityOptions ?? [],
    originFeatId: raw.originFeatId ?? null, originFeatChoice: raw.originFeatChoice ?? null, grantedFeat: raw.grantedFeat,
    skillProficiencies: raw.skillProficiencies ?? [], toolProficiency: raw.toolProficiency ?? null, equipment: raw.equipment ?? '', languages: raw.languages
  }
}
