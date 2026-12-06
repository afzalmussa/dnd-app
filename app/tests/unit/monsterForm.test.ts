import { describe, expect, it } from 'vitest'
import { blankMonster, copyAsNew, legendaryUses, setScore, withLegendaryUses } from '../../src/shared/rules/monsterForm'
import type { MonsterStats } from '../../src/shared/rules/encounter'
import { monsterUses } from '../../src/shared/rules/monsterUses'

const old = () => ({
  id: 'monster.mire.mm', kind: 'monster', name: 'Mire Tyrant', gear: 'Net', _origin: 'book',
  source: { book: 'mm', ruleset: '2024', page: 7, ocrUsed: false, flags: ['check'] },
  abilities: { str: { score: 16, mod: 3, save: 3 }, dex: { score: 16, mod: 3, save: 5 } },
  sections: { actions: [{ name: 'Bite', text: 'Made up.' }], legendaryActions: [{ name: '', text: 'Legendary Action Uses: 3 (4 in Lair). It acts.' }, { name: 'Lunge', text: 'Made up.' }] }
})

describe('the homebrew monster form', () => {
  it('starts a blank 2024 homebrew monster', () => {
    const m = blankMonster()
    expect(m.source).toMatchObject({ book: 'user', ruleset: '2024' })
    expect(Object.keys(m.abilities)).toEqual(['str', 'dex', 'con', 'int', 'wis', 'cha'])
    expect(m.abilities.cha).toEqual({ score: 10, mod: 0, save: 0 })
    expect(Object.keys(m.sections)).toEqual(['traits', 'actions', 'bonusActions', 'reactions', 'legendaryActions'])
  })

  it('copies an entry as new and leaves the original unchanged', () => {
    const m = old()
    const copy = copyAsNew(m)
    expect(copy).toMatchObject({ id: '', name: 'Mire Tyrant (copy)', gear: 'Net', source: { book: 'user', ruleset: '2024', page: null, flags: [] } })
    expect('_origin' in copy).toBe(false)
    copy.sections.actions[0].name = 'Gnaw'
    expect(m).toEqual(old())
  })

  it('works out the modifier; only a save without proficiency follows it', () => {
    expect(setScore(old(), 'str', 17).abilities.str).toEqual({ score: 17, mod: 3, save: 3 })
    expect(setScore(old(), 'str', 9).abilities.str).toEqual({ score: 9, mod: -1, save: -1 })
    expect(setScore(old(), 'dex', 8).abilities.dex).toEqual({ score: 8, mod: -1, save: 5 })
    expect(setScore({}, 'wis', 14).abilities.wis).toEqual({ score: 14, mod: 2, save: 2 })
  })

  it('writes the legendary line, keeping the rest of its text', () => {
    const m = withLegendaryUses(old(), 2, null)
    expect(m.sections.legendaryActions[0].text).toBe('Legendary Action Uses: 2. It acts.')
    expect(legendaryUses(m)).toEqual({ uses: 2, lair: null })
    expect(legendaryUses(withLegendaryUses(m, 2, 3))).toEqual({ uses: 2, lair: 3 })
    expect(legendaryUses(withLegendaryUses(blankMonster(), 2, 3))).toEqual({ uses: 2, lair: 3 })
    expect(legendaryUses(blankMonster())).toBeNull()
  })

  it('removes only the unnamed uses entry', () => {
    const m = withLegendaryUses(old(), null, null)
    expect(m.sections.legendaryActions).toEqual([{ name: 'Lunge', text: 'Made up.' }])
    expect(m.sections.actions).toEqual(old().sections.actions)
  })

  it('makes a monster the encounter tracking reads', () => {
    const m = withLegendaryUses(blankMonster(), 2, 3)
    m.sections.actions.push({ name: 'Bite (Recharge 5–6)', text: '' }, { name: 'Ward (2/Day)', text: '' })
    expect(monsterUses(m as MonsterStats, true).map((u) => [u.label, u.max, u.recharge])).toEqual([['Legendary', 3, null], ['Bite', 1, '5–6'], ['Ward', 2, null]])
  })
})
