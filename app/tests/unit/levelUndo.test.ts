import { describe, expect, it } from 'vitest'
import { attachCharacter } from '../../src/main/pdfImport'
import type { SpellInfo } from '../../src/shared/api'
import { createBlankCharacter, normalizeCharacter } from '../../src/shared/character'
import { applyLevelUp, planLevelUp, type ClassData, type LevelUpChoices, type RulesData, type SubclassData } from '../../src/shared/rules/levelUp'
import { undoLevelUp } from '../../src/shared/rules/levelUndo'
import { applyGift } from '../../src/shared/rules/partyLoot'
import type { CharacterFile } from '../../src/shared/schema/character'

const spell = (name: string, level: number) => ({ id: name, name, level, classLists: ['Cleric'], text: '', ruleset: '2024', book: 'phb24', components: null, concentration: false, ritual: false } as unknown as SpellInfo)
const spells = [spell('Burning Hands', 1), spell('Faerie Fire', 1), spell('See Invisibility', 2), spell('Daylight', 3), spell('Fireball', 3), spell('Wall of Fire', 4), spell('Aid', 2)]
const feature = (name: string, level: number, text = '') => ({ id: name, name, level, text })
const light: SubclassData = {
  id: 'light', name: 'Light Domain', classId: 'cleric', ruleset: '2024', book: 'phb24',
  features: [
    feature('Light Domain Spells', 3, 'you thereafter always have the listed spells prepared. LIGHT DOMAIN SPELLS Cleric Level Prepared Spells 3 Burning Hands, Faerie Fire, See Invisibility 5 Daylight, Fireball 7 Wall of Fire In addition, more prose.'),
    feature('Warding Flare', 3), feature('Improved Warding Flare', 6)
  ]
}
const cleric: ClassData = {
  id: 'cleric', name: 'Cleric', hitDie: 8, subclassLevel: 3, spellcasting: { ability: 'wis', casterType: 'full' },
  progression: [4, 5, 6, 7].map((level) => ({ level, proficiencyBonus: 3, featuresPrinted: level === 5 ? ['Ability Score Improvement'] : [], columns: { Cantrips: 4, 'Prepared Spells': level + 4 }, spellSlots: level === 4 ? [4, 3] : [4, 3, 2] })),
  features: [feature('Sear Undead', 5)]
}
const rogue: ClassData = {
  id: 'rogue', name: 'Rogue', hitDie: 8, subclassLevel: 3, spellcasting: null,
  progression: [{ level: 1, proficiencyBonus: 2, featuresPrinted: [], columns: {}, spellSlots: null }],
  features: [feature('Sneak Attack', 1)]
}
const data: RulesData = { classes: [cleric, rogue], subclasses: [light], feats: [], spells, weapons: [] }

function testCleric() {
  const c = createBlankCharacter()
  c.manualValues.classes = [{ name: 'Cleric', subclass: 'Light Domain', level: 4, hitDie: 8 }]
  c.manualValues.maxHp = 30
  c.manualValues.proficiencyBonus = 2
  c.state.hpCurrent = 30
  c.spellcasting.slotsMax = [4, 3, 0, 0, 0, 0, 0, 0, 0]
  c.spells = [{ id: 'fb', spellId: null, name: 'Fireball', level: 3, prepared: false, notes: '' }]
  c.customEffects = [{ id: 'cd', name: 'Channel Divinity', kind: 'feature', source: 'Cleric 2', description: '', activation: 'passive', active: true, uses: { max: 2, used: 0, resetOn: 'long' }, modifiers: [], triggers: [], duration: { type: 'permanent' } }]
  return c
}

function levelUp(c: CharacterFile, cls = cleric) {
  const plan = planLevelUp(c, cls, data)
  const asi: LevelUpChoices['asi'] = {}
  for (const r of plan.requirements) if (r.kind === 'asiOrFeat') asi[r.id] = { mode: 'asi', abilities: ['wis'], feat: '' }
  return applyLevelUp(c, plan, { hp: { method: 'average', value: 0 }, picks: {}, asi, notes: {} }, cls).character
}

describe('undo level up', () => {
  it('puts back what the level up changed', () => {
    const before = testCleric()
    const up = levelUp(before)
    expect(up.abilityScores.wis).toBe(12)
    const undone = undoLevelUp(up)!
    for (const key of ['manualValues', 'customEffects', 'spells', 'abilityScores', 'proficiencies', 'spellcasting', 'levels', 'state'] as const) expect(undone[key]).toEqual(before[key])
    expect(undone.levels).toHaveLength(up.levels.length - 1)
    expect(undone.levelUndo).toEqual([])
    expect(up.manualValues.classes[0].level).toBe(5) // the input is left alone
  })

  it('keeps inventory, notes and damage, and caps what was used', () => {
    const up = levelUp(testCleric())
    up.inventory.push({ id: 'r', itemId: null, name: 'Rope', quantity: 1, weight: 5, equipped: false, attuned: false, notes: '' })
    up.notes.general = 'Met a test goblin'
    up.state.hpCurrent -= 10
    up.state.spellSlotsUsed[2] = 2
    up.state.hitDiceUsed = { d8: 5 }
    up.state.concentration = { spellEntryId: up.spells.find((s) => s.name === 'Daylight')!.id, name: 'Daylight' }
    up.customEffects.find((e) => e.id === 'cd')!.uses!.used = 5
    const undone = undoLevelUp(up)!
    expect(undone.inventory.map((i) => i.name)).toEqual(['Rope'])
    expect(undone.notes.general).toBe('Met a test goblin')
    expect(undone.state.hpCurrent).toBe(20) // 10 damage on a maximum of 30
    expect(undone.state.spellSlotsUsed[2]).toBe(0)
    expect(undone.state.hitDiceUsed.d8).toBe(4)
    expect(undone.state.concentration).toBeNull()
    expect(undone.customEffects.find((e) => e.id === 'cd')!.uses!.used).toBe(2)
  })

  it('leaves conditions, curses, boons and ended effects as they are now', () => {
    const before = testCleric()
    const timed = { ...before.customEffects[0], id: 'timed', name: 'Test Aura', uses: null, duration: { type: 'rounds' as const, remaining: 3 } }
    before.customEffects.push(timed, { ...timed, id: 'old', name: 'Old Test Curse', kind: 'curse' })
    const up = levelUp(before)
    const aura = up.customEffects.find((e) => e.id === 'timed')!
    aura.active = false
    aura.duration = { type: 'rounds', remaining: 0 }
    up.customEffects = up.customEffects.filter((e) => e.id !== 'old')
    const curse = { ...timed, id: 'new', name: 'New Test Curse', kind: 'curse' as const }
    up.customEffects.push(curse)
    const undone = undoLevelUp(up)!
    expect(undone.customEffects.map((e) => e.id)).toEqual(['cd', 'timed', 'new'])
    expect(undone.customEffects[1]).toMatchObject({ active: false, duration: { type: 'rounds', remaining: 0 } })
    expect(undone.customEffects[2]).toEqual(curse)
  })

  it('ends concentration when the undo leaves 0 hit points', () => {
    const up = levelUp(testCleric())
    up.state.hpCurrent = 1
    up.state.concentration = { spellEntryId: 'fb', name: 'Fireball' }
    expect(undoLevelUp(up)!.state.concentration).toBeNull()
  })

  it('keeps current hit points between 0 and the maximum', () => {
    const low = levelUp(testCleric())
    low.state.hpCurrent = 1
    expect(undoLevelUp(low)!.state.hpCurrent).toBe(0)
    const high = levelUp(testCleric())
    high.state.hpCurrent = 99
    expect(undoLevelUp(high)!.state.hpCurrent).toBe(30)
  })

  it('removes the row of a second class', () => {
    const before = testCleric()
    before.manualValues.classes[0].hitDie = 10
    const up = levelUp(before, rogue)
    up.state.hitDiceUsed = { d8: 1, d10: 1 }
    const undone = undoLevelUp(up)!
    expect(undone.state.hitDiceUsed).toEqual({ d10: 1 })
    expect(undone.manualValues.classes.map((c) => c.name)).toEqual(['Cleric'])
    expect(undone.customEffects.map((e) => e.name)).toEqual(['Channel Divinity'])
  })

  it('undoes one level at a time, newest first, also after a reload', () => {
    const five = levelUp(testCleric())
    const six = normalizeCharacter(JSON.parse(JSON.stringify(levelUp(five))))
    expect(six.levelUndo!.map((s) => s.label)).toEqual(['Cleric level 5', 'Cleric level 6'])
    expect(six.levelUndo!.some((s) => 'levelUndo' in s)).toBe(false)
    const back = undoLevelUp(six)!
    expect(back.manualValues.classes[0].level).toBe(5)
    expect(undoLevelUp(back)!.manualValues.classes[0].level).toBe(4)
  })

  it('keeps gifts from the live table, so they are neither lost nor applied again', () => {
    const up = levelUp(testCleric())
    expect(applyGift(up, { id: 'g1', kind: 'coins', coins: { cp: 0, sp: 0, ep: 0, gp: 10, pp: 0 } })).toBe(true)
    expect(applyGift(up, { id: 'g2', kind: 'condition', condition: 'Poisoned' })).toBe(true)
    const undone = undoLevelUp(up)!
    expect(undone.liveGifts).toEqual(['g1', 'g2'])
    expect(undone.coins.gp).toBe(10)
    expect(undone.state.conditions).toEqual(['Poisoned'])
    expect(applyGift(undone, { id: 'g1', kind: 'coins', coins: { cp: 0, sp: 0, ep: 0, gp: 10, pp: 0 } })).toBe(false)
    expect(undone.coins.gp).toBe(10)
  })

  it('does nothing without a snapshot', () => {
    expect(undoLevelUp(createBlankCharacter())).toBeNull()
  })

  it('leaves the history out of the copy attached to a PDF', () => {
    const text = attachCharacter(Buffer.from('%PDF'), levelUp(testCleric())).toString('latin1').split('%DNDCHAR ')[1].trim()
    const attached = JSON.parse(Buffer.from(text, 'base64').toString('utf8'))
    expect(attached.manualValues.classes[0].level).toBe(5)
    expect('levelUndo' in attached).toBe(false)
  })
})
