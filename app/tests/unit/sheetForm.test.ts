import { describe, expect, it } from 'vitest'
import { createBlankCharacter } from '../../src/shared/character'
import { formValues, sheetFormHtml, type SheetTemplate } from '../../src/shared/rules/sheetForm'

const field = (name: string) => ({ name, rect: [10, 10, 100, 30], size: 8, align: 'left', multiline: false, check: false })
const template: SheetTemplate = { pages: [{ width: 612, height: 792, svg: '<svg/>', fields: [field('details_character_name'), field('details_build')] }] }

function hero() {
  const c = createBlankCharacter()
  c.name = 'Ana <script>alert(1)</script>'
  c.speciesName = 'Elf'
  c.manualValues.classes = [{ name: 'Cleric', subclass: 'Light Domain', level: 6, hitDie: 8 }]
  c.manualValues.proficiencyBonus = 3
  c.abilityScores.wis = 16
  c.abilityScores.dex = 14
  c.proficiencies.savingThrows = ['wis']
  c.proficiencies.skills = { 'sleight-of-hand': 'expertise' }
  return c
}

describe('sheet form', () => {
  it('fills the template fields from the character', () => {
    const v = formValues(hero())
    expect(v.details_build).toBe('Level 6 Elf Cleric, Light Domain')
    expect(v.details_wis_save_total).toBe('+6')
    expect(v.details_wis_save_proficiency).toBe(true)
    expect(v.details_sleightofhand_total).toBe('+8')
    expect(v.details_sleightofhand_expertise).toBe(true)
    expect(v.details_hd).toBe('6d8')
  })

  it('escapes text', () => {
    const html = sheetFormHtml(hero(), template)
    expect(html).not.toContain('<script>')
    expect(html).toContain('Level 6 Elf Cleric, Light Domain')
  })
})
