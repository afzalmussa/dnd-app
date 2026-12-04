import { describe, expect, it } from 'vitest'
import { characterFromAurora } from '../../src/shared/rules/auroraSheet'
import { applyLevelUp, planLevelUp, type ClassData, type LevelUpChoices, type RulesData } from '../../src/shared/rules/levelUp'
import { undoLevelUp } from '../../src/shared/rules/levelUndo'
import { shortRest } from '../../src/shared/rules/rest'
import { maxSpellLevel } from '../../src/shared/rules/spellPrep'
import type { CharacterFile, CustomEffect } from '../../src/shared/schema/character'
import { makeCharacter } from './helpers'

// Shaped like the imported Warlock table: no spellSlots, and no Slot Level printed at level 1.
const warlock: ClassData = {
  id: 'warlock', name: 'Warlock', hitDie: 8, subclassLevel: null, spellcasting: null, features: [],
  progression: [[1, 1, null], [2, 2, 1], [3, 2, 2]].map(([level, count, at]) => ({ level: level!, proficiencyBonus: 2, featuresPrinted: [], columns: { 'Spell Slots': count, 'Slot Level': at }, spellSlots: null }))
}
const plain = (id: string, name: string, spellSlots: number[] | null): ClassData => ({
  id, name, hitDie: 8, subclassLevel: null, spellcasting: null, features: [],
  progression: [1, 2, 3].map((level) => ({ level, proficiencyBonus: 2, featuresPrinted: [], columns: {}, spellSlots }))
})
const fighter = plain('fighter', 'Fighter', null)
const wizard = plain('wizard', 'Wizard', [2])
const data: RulesData = {
  classes: [warlock, fighter, wizard], subclasses: [], feats: [], spells: [], weapons: [],
  multiclass: { prerequisite: { minimumScore: null }, casterLevelRule: { full: ['Wizard'], half: [], third: { classes: ['Fighter'], subclasses: ['Eldritch Knight'] } }, slotTable: [{ level: 1, slots: [2, 0, 0, 0, 0, 0, 0, 0, 0] }] }
}
const none: LevelUpChoices = { hp: { method: 'average', value: 0 }, picks: {}, asi: {}, notes: {} }
const slots = (...n: number[]) => Array.from({ length: 9 }, (_, i) => n[i] ?? 0)
const of = (...classes: [string, number, string?][]) => makeCharacter((c) => {
  c.manualValues.classes = classes.map(([name, level, subclass]) => ({ name, level, subclass: subclass ?? '', hitDie: 8 }))
})
const up = (c: CharacterFile, cls: ClassData) => applyLevelUp(c, planLevelUp(c, cls, data), none, cls).character

describe('pact slots on level up', () => {
  it('fills them at level 1, where the table prints no slot level', () => {
    expect(up(makeCharacter(), warlock).spellcasting.slotsMax).toEqual(slots(1))
  })
  it('moves them when the slot level rises, used ones too, and undo moves them back', () => {
    const c = of(['Warlock', 2])
    c.spellcasting.slotsMax = slots(2)
    c.state.spellSlotsUsed = slots(1)
    const after = up(c, warlock)
    expect(after.spellcasting.slotsMax).toEqual(slots(0, 2))
    expect(after.state.spellSlotsUsed).toEqual(slots(0, 1))
    after.state.spellSlotsUsed = slots(0, 2) // one more cast at the new level
    const undone = undoLevelUp(after)!
    expect(undone.spellcasting.slotsMax).toEqual(slots(2))
    expect(undone.state.spellSlotsUsed).toEqual(slots(2))
  })
  it('keeps them when a class without spellcasting levels', () => {
    const c = of(['Warlock', 3])
    expect(up(c, fighter).spellcasting.slotsMax).toEqual(slots(0, 2))
  })
  it('leaves a multiclass with another spellcaster to the multiclass table, through undo as well', () => {
    const c = of(['Warlock', 3])
    c.spellcasting.slotsMax = slots(0, 2)
    c.state.spellSlotsUsed = slots(0, 1)
    const after = up(c, wizard)
    expect(after.spellcasting.slotsMax).toEqual(slots(2))
    expect(after.state.spellSlotsUsed).toEqual(slots(0, 1))
    expect(undoLevelUp(after)!.state.spellSlotsUsed).toEqual(slots(0, 1))
  })
  it('lets a level 1 Warlock prepare level 1 spells', () => {
    expect(maxSpellLevel(warlock, 1)).toBe(1)
    expect(maxSpellLevel(warlock, 3)).toBe(2)
  })
  it('are read from the table by the Aurora import at level 1', () => {
    const c = characterFromAurora({ fields: { details_build: 'Level 1 Elf Warlock', 'spells_1:0_:Warlock:1': 'Hex' }, page1: [] }, data)
    expect(c.spellcasting.slotsMax).toEqual(slots(1))
  })
})

describe('short rest', () => {
  const rested = (c: CharacterFile, rules?: RulesData) => { c.state.spellSlotsUsed = slots(1, 2); shortRest(c, rules); return c.state.spellSlotsUsed }
  it('restores pact slots when Warlock is the only spellcasting class', () => {
    expect(rested(of(['Warlock', 3]))).toEqual(slots())
    expect(rested(of(['Warlock', 3], ['Fighter', 1]), data)).toEqual(slots())
  })
  it('leaves slots alone otherwise', () => {
    for (const c of [of(['Wizard', 3]), of(['Warlock', 3], ['Wizard', 1]), of(['Warlock', 3], ['Fighter', 3, 'Eldritch Knight']), of(['Warlock', 3], ['Homebrew', 1])]) {
      expect(rested(c, data)).toEqual(slots(1, 2))
    }
  })
  const shape = (used: number, resetOn: 'long' | 'none' = 'long'): CustomEffect => ({ id: 'w', name: 'Order Wild Shape', kind: 'feature', source: 'Druid 2 (2024)', description: '', activation: 'bonus', active: true, uses: { max: 3, used, resetOn }, modifiers: [], triggers: [], duration: { type: 'permanent' } })
  it('gives back one Wild Shape use, never below none used', () => {
    for (const [used, left] of [[3, 2], [1, 0], [0, 0]]) {
      const c = makeCharacter((x) => { x.customEffects = [shape(used)] })
      shortRest(c)
      expect(c.customEffects[0].uses!.used).toBe(left)
    }
  })
  it('does not touch a Wild Shape counter the player set to reset by hand', () => {
    const c = makeCharacter((x) => { x.customEffects = [shape(2, 'none')] })
    shortRest(c)
    expect(c.customEffects[0].uses!.used).toBe(2)
  })
})
