import { describe, expect, it } from 'vitest'
import { characterFromAurora, paragraphs, type TextPiece } from '../../src/shared/rules/auroraSheet'
import type { ClassData, RulesData } from '../../src/shared/rules/levelUp'

const line = (text: string, y: number, x = 410): TextPiece => ({ text, x, y, size: 7 })
const fighter: ClassData = {
  id: 'fighter', name: 'Fighter', hitDie: 10, subclassLevel: 3, spellcasting: null,
  progression: [{ level: 3, proficiencyBonus: 2, featuresPrinted: [], columns: {}, spellSlots: null }],
  features: [{ id: 'sw', name: 'Second Wind', level: 1, text: 'Book text.' }, { id: 'fs', name: 'Fighting Style', level: 1, text: 'Pick one.' }]
}
const data: RulesData = { classes: [fighter], subclasses: [], feats: [], spells: [], weapons: [] }

describe('Aurora PDF import', () => {
  it('splits a box into paragraphs at blank lines', () => {
    expect(paragraphs([line('One. First', 140), line('line two.', 148), line('Two. Second.', 164)], [405, 125, 586, 635]))
      .toEqual(['One. First line two.', 'Two. Second.'])
  })

  it('builds a character from the fields and printed text', () => {
    const c = characterFromAurora({
      fields: {
        details_character_name: 'Ana', details_build: 'Level 3 Dusk Elf Fighter, Rune Warden', details_proficiency_bonus: '+2',
        details_str_score: '+3', details_str_modifier: '16', details_hp_max: '23', details_str_save_total: '+6', details_str_save_proficiency: 'Yes',
        details_attack1_weapon: 'Greatsword', details_attack1_attack: '+5 vs AC', details_attack1_damage: '2d6+3 slashing',
        'spells_1:0_:Other Spells:1': 'Hex (Dusk Elf)', 'equipment_page_gear_name.0': '[Shield]', equipment_page_coins_gp: '1,200'
      },
      page1: [line('Trance. Elves meditate.', 420, 225), line('Second Wind (1/Short Rest). Sheet text.', 140), line('Rune Pool (3/Short Rest). Dice.', 160), line('Fighting Style. Dueling. Plus two.', 180)]
    }, data)
    expect(c.speciesName).toBe('Dusk Elf')
    expect(c.manualValues.classes).toEqual([{ name: 'Fighter', subclass: 'Rune Warden', level: 3, hitDie: 10 }])
    expect(c.abilityScores.str).toBe(16)
    expect(c.attacks[0]).toMatchObject({ ability: 'str', attackBonusExtra: 0, damageBonusExtra: 0, damage: '2d6' })
    expect(c.customEffects.map((e) => e.name)).toEqual(['Second Wind', 'Fighting Style', 'Trance', 'Rune Pool (3/Short Rest)', 'Bonuses from the imported sheet'])
    expect(c.customEffects[0].uses?.max).toBe(1)
    expect(c.customEffects[1].description).toContain('Dueling. Plus two.')
    expect(c.spells[0]).toMatchObject({ name: 'Hex', alwaysPrepared: true })
    expect(c.inventory[0]).toMatchObject({ name: 'Shield', equipped: true })
    expect(c.coins.gp).toBe(1200)
  })
})
