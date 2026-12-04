import { describe, expect, it } from 'vitest'
import type { SpellInfo } from '../../src/shared/api'
import { createBlankCharacter } from '../../src/shared/character'
import { applyLevelUp, planLevelUp, type ClassData, type RulesData, type SubclassData } from '../../src/shared/rules/levelUp'
import { undoLevelUp } from '../../src/shared/rules/levelUndo'
import { checkSheet } from '../../src/shared/rules/sheetCheck'
import { alwaysPreparedSpells, needsLand, setLand } from '../../src/shared/rules/spellPrep'
import type { Land } from '../../src/shared/schema/character'

const tables: Record<Land, string> = {
  arid: 'ARID LAND Druid Level Circle Spells 3 Blur, Burning Hands, Fire Bolt 5 Fireball 7 Blight 9 Wall of Stone',
  polar: 'POLAR LAND Druid Level Circle Spells 3 Fog Cloud, Hold Person, Ray of Frost 5 Sleet Storm 7 Ice Storm 9 Cone of Cold',
  temperate: 'TEM PE RATE LAND Druid Level Circle Spells 3 Misty Step, Shocking Grasp, Sleep 5 Lightning Bolt 7 Freedom of Movement 9 Tree Stride',
  tropical: 'TROPICAL LAND Druid Level Circle Spells 3 Acid Splash, Ray of Sickness, Web 5 Stinking Cloud 7 Polymorph 9 Insect Plague'
}
const names = {
  arid: ['3 Blur', '3 Burning Hands', '3 Fire Bolt', '5 Fireball', '7 Blight', '9 Wall of Stone'],
  polar: ['3 Fog Cloud', '3 Hold Person', '3 Ray of Frost', '5 Sleet Storm', '7 Ice Storm', '9 Cone of Cold'],
  temperate: ['3 Misty Step', '3 Shocking Grasp', '3 Sleep', '5 Lightning Bolt', '7 Freedom of Movement', '9 Tree Stride'],
  tropical: ['3 Acid Splash', '3 Ray of Sickness', '3 Web', '5 Stinking Cloud', '7 Polymorph', '9 Insect Plague']
}
const spells = Object.values(names).flat().map((n) => {
  const name = n.slice(2)
  return { id: name, name, level: 1, classLists: ['Druid'], text: '', ruleset: '2024', book: 'phb24', components: null, concentration: false, ritual: false } as unknown as SpellInfo
})
const land: SubclassData = {
  id: 'land', name: 'Circle of the Land', classId: 'druid', ruleset: '2024', book: 'phb24',
  features: [{ id: 's', name: 'Circle of the Land Spells', level: 3, text: `Whenever you finish a Long Rest, choose one type of land: arid, polar, temperate, or tropical. Consult the table below that corresponds to the chosen type; you have the spells listed for your Druid level and lower prepared. ${Object.values(tables).join(' ')}` }]
}
const druid: ClassData = {
  id: 'druid', name: 'Druid', hitDie: 8, subclassLevel: 3, spellcasting: { ability: 'wis', casterType: 'full' },
  progression: [4, 5].map((level) => ({ level, proficiencyBonus: 3, featuresPrinted: [], columns: {}, spellSlots: [4, 3, 3] })),
  features: []
}
const data: RulesData = { classes: [druid], subclasses: [land], feats: [], spells, weapons: [] }

function druidAt(level: number, chosen?: Land) {
  const c = createBlankCharacter()
  c.manualValues.classes = [{ name: 'Druid', subclass: 'Circle of the Land', level, hitDie: 8, land: chosen }]
  return c
}
const read = (chosen?: Land) => alwaysPreparedSpells(land, spells, chosen)
const mine = (c: ReturnType<typeof druidAt>) => c.spells.map((s) => s.name).sort()

describe('Circle of the Land', () => {
  it.each(Object.keys(tables) as Land[])('reads the %s table only', (chosen) => {
    const r = read(chosen)
    expect(r.spells.map((x) => `${x.level} ${x.spell.name}`)).toEqual(names[chosen])
    expect(r.unmatched).toEqual([])
  })

  it('gives nothing until a land is chosen', () => {
    expect(read()).toEqual({ spells: [], unmatched: [] })
    expect(needsLand(land)).toBe(true)
    expect(needsLand({ ...land, features: [] })).toBe(false)
  })

  it('changing land swaps the spells it added and keeps the ones the player added', () => {
    const c = druidAt(5)
    c.spells = [{ id: 'own', spellId: null, name: 'Web', level: 2, prepared: true, notes: 'mine' }, { id: 'blur', spellId: null, name: 'Blur', level: 2, prepared: false, notes: 'scroll' }]
    setLand(c, 0, 'arid', land, spells)
    expect(c.manualValues.classes[0].land).toBe('arid')
    expect(mine(c)).toEqual(['Blur', 'Burning Hands', 'Fire Bolt', 'Fireball', 'Web'])
    c.state.concentration = { spellEntryId: c.spells.find((s) => s.name === 'Fireball')!.id, name: 'Fireball' }
    c.spells.find((s) => s.name === 'Fire Bolt')!.notes = 'edited'

    setLand(c, 0, 'polar', land, spells)
    // Fire Bolt had a note typed on it, so it stays as an ordinary spell.
    expect(mine(c)).toEqual(['Blur', 'Fire Bolt', 'Fog Cloud', 'Hold Person', 'Ray of Frost', 'Sleet Storm', 'Web'])
    expect(c.spells.find((s) => s.name === 'Blur')).toMatchObject({ id: 'blur', alwaysPrepared: false, notes: 'scroll' })
    expect(c.spells.find((s) => s.name === 'Fire Bolt')?.alwaysPrepared).toBe(false)
    expect(c.spells.find((s) => s.name === 'Web')).toMatchObject({ id: 'own', notes: 'mine' })
    expect(c.state.concentration).toBeNull()
  })

  it('leaves a spell the player marked always prepared', () => {
    const c = druidAt(3)
    c.spells = [{ id: 'blur', spellId: null, name: 'Blur', level: 2, prepared: true, alwaysPrepared: true, notes: 'feat' }]
    setLand(c, 0, 'arid', land, spells)
    setLand(c, 0, 'polar', land, spells)
    expect(c.spells[0]).toMatchObject({ id: 'blur', alwaysPrepared: true })
  })

  it('level-up and the sheet check use the chosen land, and undo takes the new spells back', () => {
    const c = druidAt(4)
    setLand(c, 0, 'temperate', land, spells)
    expect(checkSheet(c, data).fixes.filter((f) => f.group !== 'Missing features')).toEqual([])
    const after = applyLevelUp(c, planLevelUp(c, druid, data), { hp: { method: 'average', value: 0 }, picks: {}, asi: {}, notes: {} }, druid).character
    expect(mine(after)).toContain('Lightning Bolt')
    const undone = undoLevelUp(after)!
    expect(mine(undone)).toEqual(['Misty Step', 'Shocking Grasp', 'Sleep'])
    expect(undone.manualValues.classes[0].land).toBe('temperate')
    expect(checkSheet(druidAt(5, 'temperate'), data).fixes.map((f) => f.label)).toContain('Add Lightning Bolt')
  })
})
