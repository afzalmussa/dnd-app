import { describe, expect, it } from 'vitest'
import { changeCompanionHp, companionFrom, useWildShape } from '../../src/shared/rules/companions'
import type { MonsterStats } from '../../src/shared/rules/encounter'
import { classFeatureEffect } from '../../src/shared/rules/levelUp'
import { makeCharacter } from './helpers'

const beast = { id: 'monster.test-beast', name: 'Test Beast', creatureType: 'Beast', hp: { average: 7, dice: '2d6' }, abilities: {}, sections: {} } as unknown as MonsterStats

const druid = (name: string, used: number) => makeCharacter((c) => {
  c.customEffects = [{ id: 'w', name, kind: 'feature', source: 'Druid 2 (2024)', description: '', activation: 'bonus', active: true, uses: { max: 2, used, resetOn: 'long' }, modifiers: [], triggers: [], duration: { type: 'permanent' } }]
})

describe('companionFrom', () => {
  it('takes name and HP from the block and keeps its own copy', () => {
    const c = companionFrom(beast)
    expect(c).toMatchObject({ name: 'Test Beast', hpMax: 7, hpCurrent: 7, conditions: [], notes: '' })
    expect(c.block).toEqual(beast)
    expect(c.block).not.toBe(beast)
  })
})

describe('changeCompanionHp', () => {
  it('stays between 0 and the maximum', () => {
    const c = companionFrom(beast)
    changeCompanionHp(c, -3)
    expect(c.hpCurrent).toBe(4)
    changeCompanionHp(c, 100)
    expect(c.hpCurrent).toBe(7)
    changeCompanionHp(c, -100)
    expect(c.hpCurrent).toBe(0)
  })
})

describe('useWildShape', () => {
  it('spends one use', () => {
    const c = druid('Wild Shape', 0)
    expect(useWildShape(c)).toBe(true)
    expect(c.customEffects[0].uses!.used).toBe(1)
  })
  it('changes nothing when every use is spent', () => {
    const c = druid('Wild Shape', 2)
    const before = structuredClone(c)
    expect(useWildShape(c)).toBe(false)
    expect(c).toEqual(before)
  })
  it('is false without the feature or without a use counter', () => {
    expect(useWildShape(makeCharacter())).toBe(false)
    const c = druid('Wild Shape', 0)
    c.customEffects[0].uses = null
    expect(useWildShape(c)).toBe(false)
  })
  it('knows the name the book import gives the feature, which the level up gives uses', () => {
    const effect = classFeatureEffect('Druid', { id: 'f', name: 'Order Wild Shape', level: 2, text: '' }, { level: 2, proficiencyBonus: 2, featuresPrinted: [], columns: { 'Wild Shape': 2 }, spellSlots: null })
    expect(effect.uses?.max).toBe(2)
    const c = makeCharacter((x) => { x.customEffects = [effect] })
    expect(useWildShape(c)).toBe(true)
  })
})
