import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { BackgroundInfo, FeatInfo, ItemInfo, SpeciesInfo, SpellInfo } from '../../src/shared/api'
import { normalizeCharacter } from '../../src/shared/character'
import { SKILLS } from '../../src/shared/coreRules'
import {
  createCharacter, creationProblems, creatorRequirements, emptyChoices, pruneChoices, setEquipment, setPicks, type CreatorChoices, type CreatorData
} from '../../src/shared/rules/creator/build'
import type { ClassData } from '../../src/shared/rules/levelUp'
import { toBackgroundInfo, toSpeciesInfo } from '../../src/shared/rules/originData'
import { checkSheet } from '../../src/shared/rules/sheetCheck'

// Invented data throughout, so the tests never depend on book text.
const feature = (name: string, text = 'Text.') => ({ id: `f.${name}`, name, level: 1, text })
function fakeClass(name: string, extra: Partial<ClassData>, features: ReturnType<typeof feature>[], columns: Record<string, number> = {}, spellSlots: number[] | null = null): ClassData {
  return {
    id: `class.${name.toLowerCase()}`, name, hitDie: 10, subclassLevel: 3, spellcasting: null,
    progression: [{ level: 1, proficiencyBonus: 2, featuresPrinted: features.map((f) => f.name), columns, spellSlots }], features,
    savingThrows: ['str', 'con'], skillChoices: { count: 2, from: ['Athletics', 'History', 'Percep tion', 'Survival'] },
    weaponProficiencies: ['Simple and Martial weapons'], armorTraining: ['Light, Medium, and Heavy armor and Shields'], toolProficiencies: [],
    startingEquipment: 'Choose A or B: (A) Chain Mail, Greatsword, 4 GP; or (B) 155 GP', ...extra
  }
}
const soldier = fakeClass('Brawler', {}, [feature('Weapon Mastery'), feature('Fighting Style', 'Choose a style.')], { 'Weapon Mastery': 1 })
const mage = fakeClass('Mystic', {
  hitDie: 6, savingThrows: ['int', 'wis'], spellcasting: { ability: 'int', casterType: 'full' }, skillChoices: { count: 2, from: ['Arcana', 'Nature', 'Religion'] },
  armorTraining: ['None'], toolProficiencies: ['Choose 3 Musical Instruments (see chapter 6)'],
  startingEquipment: 'Choose A or B: (A) Musical Instrument of your choice, 5 GP; or (B) 55 GP'
}, [feature('Spellcasting')], { Cantrips: 1, 'Prepared Spells': 1 }, [2])
const sneak = fakeClass('Sneak', { toolProficiencies: ['Forgery Kit'], skillChoices: { count: 2, from: ['any'] } },
  [feature('Expertise'), feature("Thieves' Cant", 'You know it and one other language of your choice.'), feature('Druidic', 'You always have the Chatter spell prepared.')])

const spell = (name: string, level: number): SpellInfo => ({
  id: `spell.${name}`, name, level, school: null, castingTime: null, range: null, components: null, duration: null, concentration: false, ritual: false,
  classLists: ['Mystic'], text: 'A spell.', higherLevels: null, book: 'phb24', ruleset: '2024'
})
const item = (name: string, extra: Partial<ItemInfo> = {}): ItemInfo => ({
  id: `item.${name}`, name, category: 'gear', weight: 1, mastery: null, rarity: null, attunement: false, charges: null, cost: null, book: 'phb24', ruleset: '2024', ...extra
})
const ITEMS = [
  item('Greatsword', { category: 'weapon', mastery: 'Graze', weapon: { group: 'Martial', kind: 'Melee', damage: '2d6', damageType: 'Slashing', properties: [] } }),
  item('Chain Mail', { category: 'armor', armor: { baseAC: 16, addsDex: false } }), item('Musical Instrument'), item('Gaming Set')
]
const feat = (name: string): FeatInfo => ({ id: `feat.${name}`, name, category: 'Origin', prerequisite: null, text: `${name} text.`, supersededBy: null, book: 'phb24', ruleset: '2024' })

const species = (name: string, extra: Partial<SpeciesInfo> = {}): SpeciesInfo => ({
  id: `species.${name.toLowerCase()}`, name, legacy: false, creatureType: 'Humanoid', sizeOptions: ['Medium'], speedFeet: 30,
  resistances: [], spells: [], spellAbilityOptions: [], traits: [], choices: [], ...extra
})
const drake = species('Drake', {
  darkvisionFeet: 60,
  traits: [{ id: 't1', name: 'Ancestry', level: 1, text: 'Pick a colour.' }, { id: 't2', name: 'Wings', level: 5, text: 'Fly.' }],
  choices: [{ id: 'ancestry', prompt: 'Ancestry', options: [{ id: 'red', name: 'Red', text: 'Fire.', resistance: 'Fire' }, { id: 'blue', name: 'Blue', text: 'Lightning.', resistance: 'Lightning' }] }]
})
const fey = species('Fey', {
  sizeOptions: ['Medium', 'Small'], darkvisionFeet: 60, resistances: ['Poison'], spells: [{ level: 1, name: 'Glow' }], spellAbilityOptions: ['int', 'cha'],
  traits: [{ id: 't3', name: 'Lineage', level: 1, text: 'Pick a line.' }],
  choices: [{ id: 'lineage', prompt: 'Lineage', options: [{ id: 'deep', name: 'Deep', text: 'Dark.', darkvisionFeet: 120, speedFeet: 35, spells: [{ level: 1, name: 'Spark' }, { level: 3, name: 'Later' }] }] }]
})

const background = (name: string, extra: Partial<BackgroundInfo> = {}): BackgroundInfo => ({
  id: `background.${name.toLowerCase()}`, name, legacy: false, abilityOptions: ['str', 'con', 'cha'], originFeatId: 'feat.Hardy', originFeatChoice: null,
  skillProficiencies: ['Athletics', 'Intimidation'], toolProficiency: 'Forgery Kit', equipment: 'Choose A or B: (A) Gaming Set (any), 10 GP; or (B) 50 GP', ...extra
})
const old = background('Relic', {
  legacy: true, abilityOptions: [], originFeatId: null, grantedFeat: 'Old Gift', toolProficiency: 'One set of artisan’s tools', languages: 'Giant',
  equipment: 'A rock'
})

const DATA: CreatorData = {
  classes: [soldier, mage, sneak], subclasses: [], feats: [feat('Hardy'), feat('Keen')],
  spells: [spell('Zap', 0), spell('Glow', 0), spell('Spark', 0), spell('Bolt', 1), spell('Chatter', 1)],
  weapons: ITEMS.filter((i) => i.category === 'weapon'), items: ITEMS, species: [drake, fey], backgrounds: [background('Guard'), old]
}

// Answers every open requirement with its first free options.
function complete(change: Partial<CreatorChoices> = {}, data = DATA): CreatorChoices {
  let c: CreatorChoices = {
    ...emptyChoices(), name: 'Testa', classId: soldier.id, backgroundId: 'background.guard', speciesId: drake.id,
    increases: { con: 2, str: 1 }, method: 'standard', scores: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
    ...change
  }
  c = setEquipment(setEquipment(c, 'class', 'A'), 'background', 'A')
  for (let pass = 0; pass < 3; pass++) {
    const bg = data.backgrounds.find((b) => b.id === c.backgroundId)
    for (const r of creatorRequirements(c, data)) {
      // Skips what something else already grants, as a player would have to.
      const species = c.speciesSkills.map((id) => SKILLS.find((k) => k.id === id)?.name)
      const own = r.id.startsWith('feat.') ? [...c.skills.map((id) => SKILLS.find((k) => k.id === id)?.name), ...c.classTools] : []
      const taken = /^(class|feat)\.|^species\.skills$/.test(r.id) ? [...(bg?.skillProficiencies ?? []), bg?.toolProficiency?.replace(/’/g, "'"), c.backgroundTool, ...c.languages, ...own, ...(r.id === 'species.skills' ? [] : species)] : []
      const options = r.options.filter((o) => !taken.includes(o.label))
      if (r.count) c = setPicks(c, r.id, options.slice(0, r.count).map((o) => o.id))
    }
  }
  return c
}

describe('createCharacter', () => {
  it('builds a level 1 martial character', () => {
    const { character: c } = createCharacter(complete(), DATA)
    expect(c.abilityScores).toMatchObject({ str: 16, con: 15, dex: 14 })
    expect(c.manualValues.maxHp).toBe(12) // d10 + Con 2
    expect(c.state.hpCurrent).toBe(12)
    expect(c.levelUndo).toBeUndefined()
    expect(c.levels).toHaveLength(1)
    expect(c.levels[0].hp).toEqual({ method: 'max', value: 10 })
    expect(c.manualValues.classes).toEqual([{ name: 'Brawler', subclass: '', level: 1, hitDie: 10 }])
    expect(c.manualValues.proficiencyBonus).toBe(2)
    expect(c.proficiencies.savingThrows).toEqual(['str', 'con'])
    expect(c.proficiencies.armor).toEqual(['Light Armor', 'Medium Armor', 'Heavy Armor', 'Shields'])
    expect(c.proficiencies.weapons).toEqual(['Simple and Martial weapons'])
    expect(c.proficiencies.skills).toMatchObject({ athletics: 'proficient', intimidation: 'proficient', history: 'proficient', perception: 'proficient' })
    expect(c.proficiencies.tools).toEqual(['Forgery Kit'])
    expect(c.manualValues.speed).toBe(30)
    expect(c.manualValues.armorClass).toBe(16)
    expect(c.coins.gp).toBe(14)
    expect(c.inventory.map((r) => r.name)).toEqual(['Chain Mail', 'Greatsword', 'Gaming Set (Dice)'])
    expect(c.attacks[0]).toMatchObject({ name: 'Greatsword', proficient: true })
    expect(c.senses).toEqual(['Darkvision 60 ft'])
    expect(c.defenses.resistances).toEqual(['Fire'])
    expect(c.speciesId).toBe(drake.id)
    expect(c.speciesName).toBe('Drake')
    expect(c.backgroundName).toBe('Guard')
    expect(c.origin).toEqual({ backgroundIncreases: { con: 2, str: 1 }, originFeat: 'Hardy' })
    expect(c.creator).toEqual({ speciesChoices: { ancestry: 'red', size: 'Medium' } })
    const names = c.customEffects.map((e) => e.name)
    expect(names).toEqual(expect.arrayContaining(['Weapon Mastery', 'Fighting Style', 'Weapon Mastery choice', 'Ancestry', 'Hardy']))
    expect(names).not.toContain('Wings')
    expect(c.customEffects.find((e) => e.name === 'Ancestry')).toMatchObject({ kind: 'trait', description: expect.stringContaining('Chosen: Red. Fire.') })
    expect(c.spellcasting.ability).toBeNull()
  })

  it('has Common exactly once and the two chosen languages', () => {
    const c = createCharacter(complete(), DATA).character
    expect(c.proficiencies.languages).toEqual(['Common', 'Common Sign Language', 'Draconic'])
    const offered = creatorRequirements(complete(), DATA).find((r) => r.id === 'species.languages')!
    expect(offered.options.map((o) => o.id)).not.toContain('Common')
    expect(offered.options.map((o) => o.id)).not.toContain('Abyssal')
  })

  it('survives normalizeCharacter unchanged', () => {
    const c = createCharacter(complete(), DATA).character
    expect(normalizeCharacter(JSON.parse(JSON.stringify(c)))).toEqual(c)
  })

  it('gives a caster spells, slots and ability, and asks for the instrument in the equipment', () => {
    const choices = complete({ classId: mage.id })
    expect(creatorRequirements(choices, DATA).map((r) => r.id)).toEqual(expect.arrayContaining(['class.tools', 'class.equipmentTool', 'class.mystic.1.cantrips', 'class.mystic.1.prepared']))
    const { character: c, notes } = createCharacter(choices, DATA)
    expect(c.spellcasting).toEqual({ ability: 'int', slotsMax: [2, 0, 0, 0, 0, 0, 0, 0, 0] })
    expect(c.spells.map((s) => s.name)).toEqual(['Zap', 'Bolt'])
    expect(c.proficiencies.tools).toHaveLength(4)
    expect(c.proficiencies.armor).toEqual([])
    expect(c.inventory[0]).toMatchObject({ name: choices.picks['class.equipmentTool'][0] })
    expect(c.inventory[0].name).toMatch(/^Musical Instrument \(/)
    expect(notes.join(' ')).not.toMatch(/spell slots/i)
  })

  it('does not read the chapter number as a tool count', () => {
    const monkish = { ...mage, toolProficiencies: ["Choose one type of Artisan's Tools or Musical Instrument (see chapter 6)"] }
    const reqs = creatorRequirements(complete({ classId: mage.id }), { ...DATA, classes: [monkish] })
    expect(reqs.find((r) => r.id === 'class.tools')?.count).toBe(1)
  })

  it('says so when the book data has no level 1 spell slots', () => {
    const broken = { ...mage, progression: [{ ...mage.progression[0], spellSlots: [null] }] }
    const data = { ...DATA, classes: [broken] }
    expect(createCharacter(complete({ classId: mage.id }, data), data).notes.join(' ')).toMatch(/spell slots/i)
  })

  it('applies species size, speed, darkvision, resistance and always-prepared spells, and does not offer them again', () => {
    const choices = complete({ classId: mage.id, speciesId: fey.id })
    const reqs = creatorRequirements(choices, DATA)
    expect(reqs.find((r) => r.id === 'species.size')?.options.map((o) => o.id)).toEqual(['Medium', 'Small'])
    expect(reqs.find((r) => r.id === 'species.spellAbility')?.options.map((o) => o.label)).toEqual(['Intelligence', 'Charisma'])
    expect(reqs.find((r) => r.id === 'class.mystic.1.cantrips')?.options.map((o) => o.label)).toEqual(['Zap'])
    const c = createCharacter(setPicks(setPicks(choices, 'species.size', ['Small']), 'species.spellAbility', ['cha']), DATA).character
    expect(c.manualValues.speed).toBe(35)
    expect(c.senses).toEqual(['Darkvision 120 ft'])
    expect(c.defenses.resistances).toEqual(['Poison'])
    expect(c.spells.filter((s) => s.alwaysPrepared).map((s) => s.name)).toEqual(['Glow', 'Spark'])
    expect(c.creator?.speciesChoices).toEqual({ lineage: 'deep', size: 'Small', spellAbility: 'cha' })
    expect(c.customEffects.find((e) => e.name === 'Lineage')?.description).toContain('Spellcasting ability: Charisma.')
    expect(c.customEffects.find((e) => e.name === 'Fey')?.description).toContain('Size: Small.')
    // The sheet check must not propose removing species spells.
    const withSub = structuredClone(c)
    withSub.manualValues.classes[0].subclass = 'Alpha'
    const sub = { id: 'sub.a', name: 'Alpha', classId: mage.id, ruleset: '2024', book: 'phb24', features: [{ id: 's', name: 'Alpha Spells', level: 1, text: 'You always have these prepared. Cleric Level Prepared Spells 1 Bolt' }] }
    expect(checkSheet(withSub, { ...DATA, subclasses: [sub] }).fixes.filter((f) => f.group === 'Outdated spells')).toEqual([])
  })

  it('uses the species spellcasting ability when the class has none', () => {
    const c = createCharacter(setPicks(complete({ speciesId: fey.id }), 'species.spellAbility', ['cha']), DATA).character
    expect(c.spellcasting.ability).toBe('cha')
  })

  it('applies fixed class languages and spells, expertise on chosen skills, and asks to replace a doubled tool', () => {
    const choices = complete({ classId: sneak.id })
    const reqs = creatorRequirements(choices, DATA)
    const expertise = reqs.find((r) => r.id === 'class.sneak.1.expertise')!
    expect(expertise.options.map((o) => o.id)).toEqual(expect.arrayContaining(choices.skills))
    expect(reqs.find((r) => r.id === 'class.toolReplacement')).toMatchObject({ count: 1, step: 'skills' })
    const c = createCharacter(choices, DATA).character
    expect(c.proficiencies.languages).toEqual(expect.arrayContaining(["Thieves' Cant", 'Druidic', choices.picks['class.language'][0]]))
    expect(c.spells).toMatchObject([{ name: 'Chatter', alwaysPrepared: true }])
    expect(Object.values(c.proficiencies.skills).filter((v) => v === 'expertise')).toHaveLength(2)
    expect(c.proficiencies.tools).toHaveLength(2)
    expect(new Set(c.proficiencies.tools).size).toBe(2)
    expect(c.levels[0].choices).not.toHaveProperty('class.language')
  })

  it('keeps a typed note as a feature', () => {
    const choices = complete()
    const note = creatorRequirements(choices, DATA).find((r) => r.prompt.startsWith('Fighting Style'))!
    expect(note).toMatchObject({ count: 0, step: 'class', options: [] })
    const c = createCharacter({ ...choices, notes: { [note.id]: 'Archery' } }, DATA).character
    expect(c.customEffects.some((e) => e.description === 'Choice: Archery')).toBe(true)
  })

  it('lets a legacy background raise any ability and keeps both feats', () => {
    const choices = complete({ backgroundId: old.id, increases: { dex: 1, int: 1, wis: 1 } })
    const ids = creatorRequirements(choices, DATA).map((r) => r.id)
    expect(ids).toEqual(expect.arrayContaining(['background.feat', 'background.tool']))
    const { character: c, notes } = createCharacter(setPicks(choices, 'background.feat', ['feat.Keen']), DATA)
    expect(c.origin.originFeat).toBe('Keen')
    expect(c.customEffects.map((e) => e.name)).toEqual(expect.arrayContaining(['Keen', 'Old Gift']))
    expect(notes.join(' ')).toContain('Old Gift')
  })

  it("adds a legacy background's named language and keeps a language choice as text", () => {
    const choices = setPicks(complete({ backgroundId: old.id, increases: { dex: 1, int: 1, wis: 1 } }), 'background.feat', ['feat.Keen'])
    const { character: c, notes } = createCharacter(choices, DATA)
    expect(c.proficiencies.languages).toContain('Giant')
    expect(c.customEffects.map((e) => e.name)).not.toContain('Languages (Relic)')
    expect(notes.join(' ')).not.toContain('Relic languages')
    expect(creationProblems(setPicks(choices, 'species.languages', ['Giant', 'Draconic']), DATA)).toEqual(['Giant is already granted by your background. Choose another language.'])
    const chooser = { ...old, languages: 'Giant and one other language of your choice' }
    const other = createCharacter(choices, { ...DATA, backgrounds: [chooser] })
    expect(other.character.proficiencies.languages).toContain('Giant')
    expect(other.character.customEffects.find((e) => e.name === 'Languages (Relic)')?.description).toBe(chooser.languages)
  })

  it("notes a species spell ability that is not the class's", () => {
    const choices = complete({ classId: mage.id, speciesId: fey.id })
    const { character: c, notes } = createCharacter({ ...choices, speciesPicks: { ...choices.speciesPicks, spellAbility: 'cha' } }, DATA)
    expect(c.spellcasting.ability).toBe('int')
    expect(notes).toContain("Fey spells use Charisma; the sheet's spellcasting ability is Intelligence.")
    expect(createCharacter({ ...choices, speciesPicks: { ...choices.speciesPicks, spellAbility: 'int' } }, DATA).notes.join(' ')).not.toContain('Fey spells use')
  })

  it('refuses to build while something is missing', () => {
    expect(() => createCharacter(emptyChoices(), DATA)).toThrow(/class/i)
  })
})

describe('creationProblems', () => {
  it('is empty when everything is chosen', () => {
    expect(creationProblems(complete(), DATA)).toEqual([])
  })

  it('names a skill granted by both background and class', () => {
    const problems = creationProblems(complete({ skills: [] }), DATA)
    expect(problems).toEqual([])
    const doubled = setPicks(complete(), 'class.skills', ['athletics', 'history'])
    expect(creationProblems(doubled, DATA).join(' ')).toContain('Athletics')
  })

  it('blocks bad scores, a bad level, a missing name and missing data', () => {
    expect(creationProblems(complete({ method: 'rolled', rolls: [2, 15, 14, 13, 12, 10] }), DATA).join(' ')).toContain('3 to 18')
    expect(creationProblems(complete({ targetLevel: 21 }), DATA).join(' ')).toContain('1 to 20')
    expect(creationProblems(complete({ name: ' ' }), DATA).join(' ')).toContain('name')
    expect(creationProblems(complete(), { ...DATA, species: [] }).join(' ')).toContain('import')
  })
})

describe('pruneChoices', () => {
  it('drops class skills and spell picks of the old class', () => {
    const before = complete({ classId: mage.id })
    const after = pruneChoices({ ...before, classId: soldier.id }, DATA)
    expect(after.skills).toEqual([])
    expect(after.classTools).toEqual([])
    expect(Object.keys(after.picks).filter((k) => k.startsWith('class.mystic'))).toEqual([])
    expect(after.picks['class.equipmentTool']).toBeUndefined()
    expect(before.skills).not.toEqual([]) // the input is not changed
  })

  it('drops species and background picks that no longer apply', () => {
    const before = complete({ speciesId: fey.id })
    const after = pruneChoices({ ...before, speciesId: drake.id, backgroundId: old.id }, DATA)
    expect(after.speciesPicks).toEqual({})
    expect(after.size).toBe('')
    expect(after.increases).toEqual({ con: 2, str: 1 }) // a legacy background allows any
    expect(pruneChoices({ ...after, backgroundId: 'background.guard', increases: { dex: 2, str: 1 } }, DATA).increases).toEqual({ str: 1 })
    expect(after.speciesSkills).toEqual([])
  })

  it('drops equipment picked for another class or background, so its gear is never applied', () => {
    const before = complete({ classId: mage.id })
    const stale = { ...before, classId: soldier.id, backgroundId: old.id } // both texts have an option A
    const after = pruneChoices(stale, DATA)
    expect(after.equipment).toEqual({ class: '', background: '', classId: '', backgroundId: '' })
    expect(after.picks['class.equipmentTool']).toBeUndefined()
    expect(creationProblems(stale, DATA)).toEqual(expect.arrayContaining(['Choose your class equipment.', 'Choose your background equipment.']))
    expect(creatorRequirements({ ...before, classId: soldier.id }, DATA).map((r) => r.id)).not.toContain('class.equipmentTool')
  })

  it('drops expertise in a skill that is no longer chosen', () => {
    const before = complete({ classId: sneak.id })
    expect(before.picks['class.sneak.1.expertise']).toEqual(['acrobatics', 'animal-handling'])
    expect(pruneChoices({ ...before, skills: [] }, DATA).picks['class.sneak.1.expertise']).toEqual([])
  })

  it('keeps complete choices as they are', () => {
    const choices = complete({ classId: sneak.id })
    expect(pruneChoices(choices, DATA)).toEqual(choices)
  })
})

const pack = join(process.cwd(), '..', 'data-pack', 'phb24')

describe.skipIf(!existsSync(pack))('creating every class from the real data pack', () => {
  const read = (f: string) => JSON.parse(readFileSync(join(pack, f), 'utf-8'))
  const real = (): CreatorData => {
    const items: ItemInfo[] = read('items.json').map((i: any) => item(i.name, { id: i.id, category: i.category, armor: i.armor, weapon: i.weapon, mastery: i.weapon?.mastery ?? null }))
    return {
      classes: read('classes.json'), subclasses: read('subclasses.json'), feats: read('feats.json'),
      spells: read('spells.json').map((s: any) => ({ ...s, ruleset: s.source.ruleset, book: s.source.book })),
      weapons: items.filter((i) => i.category === 'weapon'), items,
      species: read('species.json').map(toSpeciesInfo), backgrounds: read('backgrounds.json').map(toBackgroundInfo)
    }
  }

  it('builds all 12 classes with every species and background', () => {
    const data = real()
    expect(data.classes).toHaveLength(12)
    data.classes.forEach((cls, i) => {
      for (const sp of [data.species[i % 10], data.species[(i + 3) % 10]]) {
        const bg = data.backgrounds[i]
        const choices = complete({ classId: cls.id, speciesId: sp.id, backgroundId: bg.id, increases: { [bg.abilityOptions[0]]: 2, [bg.abilityOptions[1]]: 1 } }, data)
        expect(creationProblems(choices, data), `${cls.name} ${sp.name} ${bg.name}`).toEqual([])
        const featSkills = Object.entries(choices.picks).filter(([id]) => /^feat\..*\.skills$/.test(id))
          .flatMap(([, v]) => v).filter((v) => SKILLS.some((k) => k.id === v)).length
        const { character: c } = createCharacter(choices, data)
        expect(c.proficiencies.savingThrows, cls.name).toHaveLength(2)
        expect(Object.keys(c.proficiencies.skills).length, cls.name).toBe(cls.skillChoices!.count + 2 + choices.speciesSkills.length + featSkills)
        expect(c.manualValues.maxHp, cls.name).toBeGreaterThan(0)
        if (['Bard', 'Cleric', 'Druid', 'Sorcerer', 'Wizard'].includes(cls.name)) expect(c.spellcasting.slotsMax[0], cls.name).toBe(2)
      }
    })
  })

  it('asks every class with level 1 Weapon Mastery for its masteries', () => {
    const data = real()
    const masters = data.classes.filter((cls) => cls.features.some((f) => f.level === 1 && f.name === 'Weapon Mastery'))
    expect(masters.map((c) => c.name)).toEqual(['Barbarian', 'Fighter', 'Paladin', 'Ranger', 'Rogue'])
    for (const cls of masters) {
      const req = creatorRequirements(complete({ classId: cls.id }, data), data).find((r) => r.id === `${cls.id}.1.mastery`)
      expect(req?.count, cls.name).toBe(cls.name === 'Fighter' ? 3 : 2)
    }
  })

  it('asks for a written note only where the feature has a choice', () => {
    const data = real()
    const notes = data.classes.flatMap((cls) => creatorRequirements(complete({ classId: cls.id }, data), data)
      .filter((r) => r.count === 0 && /write down what you chose/.test(r.prompt)).map((r) => r.prompt.split(':')[0]))
    expect(notes).toEqual(['Eldritch Invocations'])
  })
})
