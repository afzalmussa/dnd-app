import { describe, expect, it } from 'vitest'
import type { SpellInfo } from '../../src/shared/api'
import { createBlankCharacter } from '../../src/shared/character'
import { applyLevelUp, planLevelUp, type ClassData, type RulesData, type SubclassData } from '../../src/shared/rules/levelUp'
import { applyFixes, checkSheet } from '../../src/shared/rules/sheetCheck'
import { sheetHtml } from '../../src/shared/rules/sheetHtml'
import { alwaysPreparedSpells, preparedCounts } from '../../src/shared/rules/spellPrep'

const spell = (name: string, level: number) => ({ id: name, name, level, classLists: ['Cleric'], text: '', ruleset: '2024', book: 'phb24', components: null, concentration: false, ritual: false } as unknown as SpellInfo)
const spells = [spell('Burning Hands', 1), spell('Faerie Fire', 1), spell('See Invisibility', 2), spell('Daylight', 3), spell('Fireball', 3), spell('Flaming Sphere', 2), spell('Wall of Fire', 4), spell('Aid', 2)]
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
  progression: [4, 5, 6, 7].map((level) => ({ level, proficiencyBonus: 3, featuresPrinted: [], columns: { Cantrips: 4, 'Prepared Spells': level + 4 }, spellSlots: [4, 3, 3] })),
  features: [feature('Sear Undead', 5)]
}
const data: RulesData = { classes: [cleric], subclasses: [light], feats: [], spells, weapons: [] }

function auriviel(level: number) {
  const c = createBlankCharacter()
  c.manualValues.classes = [{ name: 'Cleric', subclass: 'Light Domain', level, hitDie: 8 }]
  c.spells = ['Flaming Sphere', 'Fireball'].map((name) => ({ id: name, spellId: null, name, level: 3, prepared: true, notes: 'Always Prepared' }))
  c.spells.push({ id: 'aid', spellId: null, name: 'Aid', level: 2, prepared: true, notes: '' })
  return c
}

describe('subclass features and spells', () => {
  it('reads the spell table out of the feature text and stops at the prose', () => {
    const r = alwaysPreparedSpells(light, spells)
    expect(r.spells.map((x) => `${x.level} ${x.spell.name}`)).toEqual(['3 Burning Hands', '3 Faerie Fire', '3 See Invisibility', '5 Daylight', '5 Fireball', '7 Wall of Fire'])
    expect(r.unmatched).toEqual([])
  })

  it('level-up adds the features and spells of the subclass already chosen', () => {
    const plan = planLevelUp(auriviel(5), cleric, data)
    const after = applyLevelUp(auriviel(5), plan, { hp: { method: 'average', value: 0 }, picks: {}, asi: {}, notes: {} }, cleric).character
    expect(after.customEffects.map((e) => e.name)).toContain('Improved Warding Flare')
    expect(after.spells.find((s) => s.name === 'Daylight')?.alwaysPrepared).toBe(true)
    expect(after.spells.some((s) => s.name === 'Wall of Fire')).toBe(false)
  })

  it('the sheet check offers what is missing and the outdated spell, then finds nothing', () => {
    const c = auriviel(6)
    const { fixes } = checkSheet(c, data)
    expect(fixes.map((f) => f.label)).toContain('Remove Flaming Sphere')
    expect(fixes.some((f) => f.label.startsWith('Improved Warding Flare'))).toBe(true)
    const after = applyFixes(c, fixes)
    expect(checkSheet(after, data).fixes).toEqual([])
    expect(preparedCounts(after, data.classes)).toMatchObject({ prepared: 1, preparedMax: 10 })
  })

  it('the printable sheet escapes what the player typed', () => {
    const c = auriviel(6)
    c.name = '<script>x</script>'
    expect(sheetHtml(c)).not.toContain('<script>')
  })
})
