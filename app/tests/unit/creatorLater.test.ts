import { describe, expect, it } from 'vitest'
import type { FeatInfo, SpeciesInfo, SpellInfo } from '../../src/shared/api'
import { createBlankCharacter } from '../../src/shared/character'
import { applyLevelUp, missingChoices, planLevelUp, type ClassData, type LevelUpChoices, type Requirement, type RulesData } from '../../src/shared/rules/levelUp'
import { undoLevelUp } from '../../src/shared/rules/levelUndo'
import type { CharacterFile } from '../../src/shared/schema/character'

// Invented data throughout (the feat and trait names are the ones the rules key on).
const spell = (name: string, level: number, classLists = ['Wizard']): SpellInfo => ({
  id: `spell.${name}`, name, level, school: null, castingTime: null, range: null, components: null, duration: null, concentration: false, ritual: false,
  classLists, text: 'A spell.', higherLevels: null, book: 'phb24', ruleset: '2024'
})
const SPELLS = [...['Bolt', 'Ward', 'Mend', 'Fog', 'Leap', 'Rune', 'Gust', 'Veil', 'Husk', 'Pyre'].map((n) => spell(n, 1)), spell('Mist Step', 2, [])]
const feat = (name: string): FeatInfo => ({ id: `feat.${name}`, name, category: 'General', prerequisite: null, text: `${name} text.`, supersededBy: null, book: 'phb24', ruleset: '2024' })
const trait = (name: string, level: number) => ({ id: `t.${name}`, name, level, text: `${name} text.` })
const species = (name: string, extra: Partial<SpeciesInfo>): SpeciesInfo => ({
  id: `species.${name.toLowerCase()}`, name, legacy: false, creatureType: 'Humanoid', sizeOptions: ['Medium'], speedFeet: 30,
  resistances: [], spells: [], spellAbilityOptions: [], traits: [], choices: [], ...extra
})
const dragonborn = species('Dragonborn', { traits: [trait('Breath Weapon', 1), trait('Draconic Flight', 5)] })
const elf = species('Elf', {
  choices: [{ id: 'lineage', prompt: 'Elven Lineage', options: [
    { id: 'high', name: 'High Elf', text: '', spells: [{ level: 1, name: 'Bolt' }, { level: 3, name: 'Mist Step' }, { level: 5, name: 'Unwritten' }] },
    { id: 'wood', name: 'Wood Elf', text: '', spells: [{ level: 3, name: 'Fog' }] }
  ] }]
})

const rows = (extra: (level: number) => object) => Array.from({ length: 6 }, (_, i) => ({
  level: i + 1, proficiencyBonus: 2, featuresPrinted: [] as string[], columns: {}, spellSlots: null as number[] | null, ...extra(i + 1)
}))
const fighter: ClassData = {
  id: 'class.brawler', name: 'Brawler', hitDie: 10, subclassLevel: 3, spellcasting: null, features: [],
  progression: rows((level) => ({ featuresPrinted: level === 4 ? ['Ability Score Improvement'] : [] }))
}
const wizard: ClassData = {
  id: 'class.wizard', name: 'Wizard', hitDie: 6, subclassLevel: 3, spellcasting: { ability: 'int', casterType: 'full' },
  features: [{ id: 'f.cast', name: 'Spellcasting', level: 1, text: 'Spellbook. It starts with six level 1 Wizard spells of your choice.' }],
  progression: rows((level) => ({ columns: { 'Prepared Spells': level + 3 }, spellSlots: [2] }))
}
const data: RulesData = { classes: [fighter, wizard], subclasses: [], feats: [feat('Tough'), feat('Grit')], spells: SPELLS, weapons: [], species: [dragonborn, elf] }

function hero(level: number, extra: Partial<CharacterFile> = {}, cls = fighter): CharacterFile {
  const c = createBlankCharacter()
  c.manualValues.classes = [{ name: cls.name, subclass: 'Alpha', level, hitDie: cls.hitDie! }]
  c.manualValues.maxHp = 30
  c.manualValues.proficiencyBonus = 2
  c.state.hpCurrent = 30
  return Object.assign(c, extra)
}
const made = (speciesId: string, speciesChoices: Record<string, string> = {}): Partial<CharacterFile> =>
  ({ speciesId, speciesName: speciesId === elf.id ? 'Elf' : 'Dragonborn', creator: { speciesChoices } })

function up(c: CharacterFile, cls = fighter, choices: Partial<LevelUpChoices> = {}) {
  const plan = planLevelUp(c, cls, data)
  return applyLevelUp(c, plan, { hp: { method: 'average', value: 0 }, picks: {}, asi: {}, notes: {}, ...choices }, cls).character
}
const names = (c: CharacterFile) => c.customEffects.map((e) => e.name)

describe('species traits at later levels', () => {
  it('adds a trait at its total level, and undo takes it back', () => {
    const before = hero(4, made(dragonborn.id))
    const after = up(before)
    expect(after.customEffects.find((e) => e.name === 'Draconic Flight')).toMatchObject({ kind: 'trait', source: 'Dragonborn (2024)', description: 'Draconic Flight text.' })
    expect(names(after)).not.toContain('Breath Weapon')
    expect(names(undoLevelUp(after)!)).not.toContain('Draconic Flight')
    expect(names(up(hero(3, made(dragonborn.id))))).not.toContain('Draconic Flight')
  })

  it('counts the total level when it is reached by multiclassing', () => {
    const after = up(hero(4, made(dragonborn.id)), wizard, { picks: {} })
    expect(names(after)).toContain('Draconic Flight')
  })

  it('adds the chosen option spell of that level, always prepared, and does not offer it as a pick', () => {
    const after = up(hero(2, made(elf.id, { lineage: 'high' })))
    expect(after.spells.map((s) => [s.name, s.prepared, s.alwaysPrepared, s.markedBy])).toEqual([['Mist Step', true, true, 'Elf']])
    expect(up(hero(4, made(elf.id, { lineage: 'high' }))).spells).toMatchObject([{ name: 'Unwritten', spellId: null, alwaysPrepared: true }])
    const wiz = planLevelUp(hero(4, made(elf.id, { lineage: 'wood' }), wizard), wizard, { ...data, species: [{ ...elf, spells: [{ level: 5, name: 'Ward' }] }] })
    const offered = wiz.requirements.flatMap((r) => (r.kind === 'spells' ? r.options.map((s) => s.name) : []))
    expect(offered).not.toContain('Ward')
  })

  it('warns when a creator character\'s species is not in the data', () => {
    expect(planLevelUp(hero(4, made('species.lost')), fighter, data).warnings).toContainEqual(expect.stringMatching(/species is not in the book data/))
    expect(planLevelUp(hero(4, made(dragonborn.id)), fighter, data).warnings).toEqual([])
  })

  it('leaves a character without creator as it was', () => {
    const before = hero(4, { speciesId: dragonborn.id })
    const after = up(before)
    expect(names(after)).toEqual([])
    expect(after.manualValues.maxHp).toBe(36)
    expect(after.creator).toBeUndefined()
  })
})

describe('hit points per level', () => {
  const tough = { creator: { speciesChoices: {}, perLevelHp: [{ name: 'Tough', hp: 2 }, { name: 'Dwarven Toughness', hp: 1 }] } }

  it('adds them on each level, and undo removes them with the level', () => {
    const before = hero(1, structuredClone(tough))
    const after = up(before)
    expect(after.manualValues.maxHp).toBe(30 + 6 + 3)
    expect(after.state.hpCurrent).toBe(39)
    const undone = undoLevelUp(after)!
    expect(undone.manualValues.maxHp).toBe(30)
    expect(undone.state.hpCurrent).toBe(30)
    expect(undone.creator).toEqual(before.creator)
  })

  const takeFeat = (id: string) => ({ asi: { 'class.brawler.4.asi': { mode: 'feat' as const, abilities: [], feat: id } } })

  it('Tough as a level up feat: 2 per level at once and later, all undone', () => {
    const before = hero(3, { creator: { speciesChoices: {} } })
    const after = up(before, fighter, takeFeat('feat.Tough'))
    expect(after.creator?.perLevelHp).toEqual([{ name: 'Tough', hp: 2 }])
    expect(after.manualValues.maxHp).toBe(30 + 6 + 8)
    expect(after.state.hpCurrent).toBe(44)
    expect(up(after).manualValues.maxHp).toBe(44 + 6 + 2)
    const undone = undoLevelUp(after)!
    expect(undone.creator).toEqual({ speciesChoices: {} })
    expect([undone.manualValues.maxHp, undone.state.hpCurrent]).toEqual([30, 30])
  })

  it('Tough on a character without creator stays text only', () => {
    const after = up(hero(3), fighter, takeFeat('feat.Tough'))
    expect(after.manualValues.maxHp).toBe(36)
    expect(after.creator).toBeUndefined()
  })
})

describe('creator Wizard spellbook', () => {
  const entry = (name: string, prepared: boolean) => ({ id: name, spellId: `spell.${name}`, name, level: 1, prepared, notes: '' })
  const book = () => [entry('Bolt', true), entry('Ward', false), entry('Mend', false)]
  const mage = (extra: Partial<CharacterFile> = {}) => hero(1, { creator: { speciesChoices: {} }, spells: book(), ...extra }, wizard)
  const spellReq = (reqs: Requirement[], id: string) => reqs.find((r) => r.id === id) as Extract<Requirement, { kind: 'spells' }>
  const ids = (list: string[]) => list.map((n) => `spell.${n}`)

  it('asks for 2 new book spells and prepares from the book, including the new ones', () => {
    const before = mage()
    const plan = planLevelUp(before, wizard, data)
    const added = spellReq(plan.requirements, 'class.wizard.2.spellbook')
    expect(added.count).toBe(2)
    expect(added.options.map((s) => s.name)).not.toContain('Ward')
    const prepared = spellReq(plan.requirements, 'class.wizard.2.prepared')
    expect(prepared.count).toBe(1)
    expect(prepared.options.map((s) => s.name)).toEqual(expect.arrayContaining(['Ward', 'Mend', 'Fog']))
    expect(prepared.options.map((s) => s.name)).not.toContain('Bolt')

    const choices: LevelUpChoices = { hp: { method: 'average', value: 0 }, asi: {}, notes: {}, picks: { [added.id]: ids(['Fog', 'Leap']), [prepared.id]: ids(['Rune']) } }
    expect(missingChoices(plan, choices).join(' ')).toContain('0/1') // Rune is not in the book
    choices.picks[prepared.id] = ids(['Fog'])
    expect(missingChoices(plan, choices)).toEqual([])
    const after = applyLevelUp(before, plan, choices, wizard).character
    expect(after.spells.map((s) => [s.name, s.prepared])).toEqual([['Bolt', true], ['Ward', false], ['Mend', false], ['Fog', true], ['Leap', false]])
    expect(undoLevelUp(after)!.spells).toEqual(book())

    const old = applyLevelUp(before, plan, { ...choices, picks: { [added.id]: ids(['Fog', 'Leap']), [prepared.id]: ids(['Ward']) } }, wizard).character
    expect(old.spells.filter((s) => s.name === 'Ward')).toMatchObject([{ id: 'Ward', prepared: true }])
  })

  it('a new Wizard class starts its book with six', () => {
    const plan = planLevelUp(hero(2, { creator: { speciesChoices: {} } }), wizard, data)
    expect(spellReq(plan.requirements, 'class.wizard.1.spellbook').count).toBe(6)
    expect(spellReq(plan.requirements, 'class.wizard.1.prepared').count).toBe(4)
  })

  it('a Wizard without creator is asked as before', () => {
    const plan = planLevelUp(mage({ creator: undefined }), wizard, data)
    expect(plan.requirements.map((r) => r.id)).not.toContain('class.wizard.2.spellbook')
    expect(spellReq(plan.requirements, 'class.wizard.2.prepared').options.map((s) => s.name)).not.toContain('Ward')
  })
})
