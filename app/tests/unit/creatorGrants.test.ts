import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { BackgroundInfo, FeatInfo, ItemInfo, SpeciesInfo, SpellInfo } from '../../src/shared/api'
import { createBlankCharacter } from '../../src/shared/character'
import { LANGUAGES, SKILLS, TOOLS } from '../../src/shared/coreRules'
import { initiativeBonus } from '../../src/shared/rules/abilities'
import {
  createCharacter, creationProblems, creatorRequirements, emptyChoices, pruneChoices, setEquipment, setPicks, type CreatorChoices, type CreatorData
} from '../../src/shared/rules/creator/build'
import { applyClassChoices, applyFeat, classChoiceRequirements, featRequirements } from '../../src/shared/rules/creator/grants'
import { applyLevelUp, planLevelUp, type ClassData } from '../../src/shared/rules/levelUp'
import { undoLevelUp } from '../../src/shared/rules/levelUndo'
import { toBackgroundInfo, toSpeciesInfo } from '../../src/shared/rules/originData'
import { checkSheet } from '../../src/shared/rules/sheetCheck'
import { preparedCounts } from '../../src/shared/rules/spellPrep'
import { armorClass } from '../../src/shared/rules/summary'

// Invented data throughout (the feat and feature names are the ones the rules key on).
const feature = (name: string, text = 'Text.') => ({ id: `f.${name}`, name, level: 1, text })
function fakeClass(name: string, extra: Partial<ClassData>, features: ReturnType<typeof feature>[], columns: Record<string, number | string> = {}, spellSlots: number[] | null = null): ClassData {
  return {
    id: `class.${name.toLowerCase()}`, name, hitDie: 10, subclassLevel: 3, spellcasting: null,
    progression: [1, 2].map((level) => ({ level, proficiencyBonus: 2, featuresPrinted: level === 1 ? features.map((f) => f.name) : [], columns, spellSlots })), features,
    savingThrows: ['str', 'con'], skillChoices: { count: 2, from: ['any'] },
    weaponProficiencies: ['Simple weapons'], armorTraining: ['Light armor'], toolProficiencies: [],
    startingEquipment: 'Choose A or B: (A) Leather Armor, Dagger, 4 GP; or (B) Dagger, Club, Greatclub, Shortbow, 55 GP', ...extra
  }
}
const fighter = fakeClass('Brawler', {}, [feature('Fighting Style', 'Gain a Fighting Style feat of your choice.')])
const casting = { ability: 'wis' as const, casterType: 'full' }
const cleric = fakeClass('Cleric', { spellcasting: casting }, [feature('Divine Order', 'Choose one role.')], { Cantrips: 1 }, [2])
const druid = fakeClass('Druid', { spellcasting: casting }, [feature('Primal Order', 'Choose one role.')], { Cantrips: 1 }, [2])
const wizard = fakeClass('Wizard', { spellcasting: { ability: 'int', casterType: 'full' } },
  [feature('Spellcasting', 'Spellbook. It starts with six level 1 Wizard spells of your choice.')], { Cantrips: 1, 'Prepared Spells': 4 }, [2])
const monk = fakeClass('Monk', { weaponProficiencies: ['Simple weapons'] }, [feature('Martial Arts'), feature('Unarmored Defense')], { 'Martial Arts': '1d6' })
const warlock = fakeClass('Warlock', {}, [feature('Eldritch Invocations', 'You gain one invocation.')])
const rogue = fakeClass('Sneak', {}, [feature('Expertise')])

const spell = (name: string, level: number, classLists: string[]): SpellInfo => ({
  id: `spell.${name}`, name, level, school: null, castingTime: null, range: null, components: null, duration: null, concentration: false, ritual: false,
  classLists, text: 'A spell.', higherLevels: null, book: 'phb24', ruleset: '2024'
})
const ALL = ['Cleric', 'Druid', 'Wizard']
const SPELLS = [
  ...['Glow', 'Zap', 'Hum', 'Tick', 'Wink'].map((n) => spell(n, 0, ALL)),
  ...['Bolt', 'Ward', 'Mend', 'Fog', 'Leap', 'Rune', 'Gust', 'Veil'].map((n) => spell(n, 1, ALL))
]
const item = (name: string, extra: Partial<ItemInfo> = {}): ItemInfo => ({
  id: `item.${name}`, name, category: 'gear', weight: 1, mastery: null, rarity: null, attunement: false, charges: null, cost: null, book: 'phb24', ruleset: '2024', ...extra
})
const weapon = (name: string, group: string, kind: string, damage: string, properties: string[] = []) =>
  item(name, { category: 'weapon', weapon: { group, kind, damage, damageType: 'Bludgeoning', properties } })
const ITEMS = [
  item('Leather Armor', { category: 'armor', armor: { baseAC: 11, addsDex: true } }),
  weapon('Dagger', 'Simple', 'Melee', '1d4', ['Finesse', 'Light']), weapon('Club', 'Simple', 'Melee', '1d4', ['Light']),
  weapon('Greatclub', 'Simple', 'Melee', '1d8'), weapon('Shortbow', 'Simple', 'Ranged', '1d4')
]

const feat = (name: string, text = `${name} text.`, category = 'Origin'): FeatInfo => ({ id: `feat.${name}`, name, category, prerequisite: null, text, supersededBy: null, book: 'phb24', ruleset: '2024' })
const FEATS = [
  feat('Magic Initiate', 'Spells. Repeatable. Different list each time.'),
  feat('Skilled', 'Three skills or tools. Repeatable.'),
  feat('Crafter', "Three Artisan's Tools from the table: Carpenter’s Tools, Mason's Tools, Smith's Tools, Weaver's Tools."),
  feat('Musician'), feat('Tough'), feat('Alert'), feat('Lucky'),
  feat('Defense', '+1 AC in armour.', 'Fighting Style'), feat('Archery', 'Ranged.', 'Fighting Style')
]

const species = (name: string, extra: Partial<SpeciesInfo> = {}): SpeciesInfo => ({
  id: `species.${name.toLowerCase()}`, name, legacy: false, creatureType: 'Humanoid', sizeOptions: ['Medium'], speedFeet: 30,
  resistances: [], spells: [], spellAbilityOptions: [], traits: [], choices: [], ...extra
})
const trait = (name: string, text = 'Text.') => ({ id: `t.${name}`, name, level: 1, text })
const plain = species('Plain')
const human = species('Human', { traits: [trait('Skillful', 'You gain proficiency in one skill of your choice.'), trait('Versatile', 'You gain an Origin feat.')] })
const elf = species('Elf', { traits: [trait('Keen Senses', 'You have proficiency in the Insight, Perception, or Survival skill.')], spells: [{ level: 1, name: 'Glow' }], spellAbilityOptions: ['cha'] })
const dwarf = species('Dwarf', { traits: [trait('Dwarven Toughness', 'Your Hit Point maximum increases by 1.')] })

const background = (name: string, originFeatId: string | null, extra: Partial<BackgroundInfo> = {}): BackgroundInfo => ({
  id: `background.${name}`, name, legacy: false, abilityOptions: ['str', 'con', 'cha'], originFeatId, originFeatChoice: null,
  skillProficiencies: ['Athletics', 'Intimidation'], toolProficiency: 'Forgery Kit', equipment: 'Choose A or B: (A) 10 GP; or (B) 50 GP', ...extra
})
const BACKGROUNDS = [
  ...FEATS.filter((f) => f.category === 'Origin').map((f) => background(f.name, f.id)),
  background('Priest', 'feat.Magic Initiate', { originFeatChoice: 'Cleric' }),
  background('Relic', null, { legacy: true, abilityOptions: [], grantedFeat: 'Old Gift' })
]

const DATA: CreatorData = {
  classes: [fighter, cleric, druid, wizard, monk, warlock, rogue], subclasses: [], feats: FEATS, spells: SPELLS,
  weapons: ITEMS.filter((i) => i.category === 'weapon'), items: ITEMS, species: [plain, human, elf, dwarf], backgrounds: BACKGROUNDS
}

const optionB = (classId: string) => ({ classId, equipment: setEquipment({ ...emptyChoices(), classId }, 'class', 'B').equipment })

// Answers every open requirement with its first options nothing else has taken.
function complete(change: Partial<CreatorChoices> = {}, data = DATA, preset: Record<string, string[]> = {}): CreatorChoices {
  let c: CreatorChoices = {
    ...emptyChoices(), name: 'Testa', classId: fighter.id, backgroundId: 'background.Lucky', speciesId: plain.id,
    increases: { con: 2, str: 1 }, method: 'standard', scores: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
    ...change
  }
  c = setEquipment(setEquipment(c, 'class', c.equipment.class || 'A'), 'background', 'A')
  const background = data.backgrounds.find((b) => b.id === c.backgroundId)
  const cls = data.classes.find((k) => k.id === c.classId)
  const granted = [
    ...(background?.skillProficiencies ?? []).flatMap((n) => SKILLS.find((s) => s.name === n)?.id ?? []),
    background?.toolProficiency?.replace(/’/g, "'") ?? '', ...(cls?.toolProficiencies ?? [])
  ]
  for (let pass = 0; pass < 3; pass++) {
    const taken = new Set(granted)
    for (const id of creatorRequirements(c, data).map((r) => r.id)) {
      const r = creatorRequirements(c, data).find((x) => x.id === id)
      if (!r?.count) continue
      const shared = !/expertise|mastery/.test(id)
      const picks = preset[id] ?? r.options.filter((o) => !shared || !taken.has(o.id)).slice(0, r.count).map((o) => o.id)
      c = setPicks(c, id, picks)
      if (shared) picks.forEach((p) => { if (SKILLS.some((s) => s.id === p) || TOOLS.includes(p) || LANGUAGES.includes(p)) taken.add(p) })
    }
  }
  return c
}

const build = (change: Partial<CreatorChoices> = {}, preset: Record<string, string[]> = {}) => {
  const choices = complete(change, DATA, preset)
  expect(creationProblems(choices, DATA)).toEqual([])
  return { choices, ...createCharacter(choices, DATA) }
}
const reqs = (choices: CreatorChoices) => creatorRequirements(choices, DATA)
const req = (choices: CreatorChoices, id: string) => reqs(choices).find((r) => r.id === id)!
const effect = (c: ReturnType<typeof build>['character'], name: string) => c.customEffects.find((e) => e.name === name)

describe('Magic Initiate', () => {
  it('uses the list the background names: 2 cantrips and a level 1 spell, always prepared', () => {
    const { choices, character: c, notes } = build({ backgroundId: 'background.Priest' })
    expect(reqs(choices).map((r) => r.id)).not.toContain('feat.background.list')
    expect(req(choices, 'feat.background.cantrips')).toMatchObject({ count: 2, step: 'spells' })
    expect(req(choices, 'feat.background.spell')).toMatchObject({ count: 1, step: 'spells' })
    expect(req(choices, 'feat.background.ability').options.map((o) => o.id)).toEqual(['int', 'wis', 'cha'])
    expect(c.spells.map((s) => [s.name, s.level, s.alwaysPrepared, s.markedBy])).toEqual([
      ['Glow', 0, true, 'Magic Initiate'], ['Zap', 0, true, 'Magic Initiate'], ['Bolt', 1, true, 'Magic Initiate']
    ])
    expect(c.spellcasting.ability).toBe('int') // a Brawler has no other
    expect(effect(c, 'Magic Initiate')).toMatchObject({ uses: { max: 1, resetOn: 'long' }, description: expect.stringContaining('Cleric') })
    expect(c.origin.originFeat).toBe('Magic Initiate (Cleric)')
    expect(notes.join(' ')).not.toContain('by hand')
    expect(preparedCounts(c, DATA.classes)).toMatchObject({ prepared: 0, cantrips: 0 })
  })

  it('asks for the list when nothing fixes it', () => {
    expect(featRequirements('Magic Initiate', null, DATA).map((r) => r.id)).toEqual(['list', 'ability'])
    expect(featRequirements('Magic Initiate', null, DATA)[0].options.map((o) => o.id)).toEqual(['Cleric', 'Druid', 'Wizard'])
    expect(featRequirements('Magic Initiate', 'Druid', DATA).map((r) => r.id)).toEqual(['ability', 'cantrips', 'spell'])
    expect(featRequirements('Magic Initiate', null, DATA, { list: ['Wizard'] }).map((r) => r.id)).toEqual(['list', 'ability', 'cantrips', 'spell'])
  })

  it('does not offer a spell the species already grants, nor offer its picks to the class', () => {
    const choices = complete({ backgroundId: 'background.Priest', speciesId: elf.id, classId: cleric.id })
    expect(req(choices, 'feat.background.cantrips').options.map((o) => o.label)).not.toContain('Glow')
    const mine = choices.picks['feat.background.cantrips']
    for (const id of ['class.cleric.1.cantrips', 'class.orderCantrip']) {
      const offered = reqs(setPicks(choices, 'class.order', ['Thaumaturge'])).find((r) => r.id === id)?.options.map((o) => o.id) ?? []
      expect(offered.filter((o) => mine.includes(o))).toEqual([])
    }
  })

  it('needs a different list the second time, and survives the sheet check', () => {
    const { choices, character: c } = build({ backgroundId: 'background.Priest', speciesId: human.id }, { 'species.feat': ['feat.Magic Initiate'] })
    expect(req(choices, 'feat.species.list').options.map((o) => o.id)).toEqual(['Druid', 'Wizard'])
    expect(c.spells).toHaveLength(6)
    expect(new Set(c.spells.map((s) => s.name)).size).toBe(6)
    c.manualValues.classes[0].subclass = 'Alpha'
    const sub = { id: 'sub.a', name: 'Alpha', classId: fighter.id, ruleset: '2024', book: 'phb24', features: [{ id: 's', name: 'Alpha Spells', level: 1, text: 'You always have these prepared. Cleric Level Prepared Spells 1 Veil' }] }
    expect(checkSheet(c, { ...DATA, subclasses: [sub] }).fixes.filter((f) => f.group === 'Outdated spells')).toEqual([])
  })
})

describe('other Origin feats', () => {
  it('Skilled: three skills or tools', () => {
    const { choices, character: c } = build({ backgroundId: 'background.Skilled' }, { 'feat.background.skills': ['arcana', 'nature', "Smith's Tools"] })
    expect(req(choices, 'feat.background.skills')).toMatchObject({ count: 3, step: 'skills' })
    expect(req(choices, 'feat.background.skills').options).toHaveLength(SKILLS.length + TOOLS.length)
    expect(c.proficiencies.skills).toMatchObject({ arcana: 'proficient', nature: 'proficient' })
    expect(c.proficiencies.tools).toContain("Smith's Tools")
    expect(creationProblems(setPicks(choices, 'feat.background.skills', ['athletics', 'arcana', 'nature']), DATA).join(' ')).toContain('Athletics')
  })

  it("Crafter: three of the Artisan's Tools its table lists", () => {
    const { choices, character: c } = build({ backgroundId: 'background.Crafter' })
    expect(req(choices, 'feat.background.tools').options.map((o) => o.id)).toEqual(["Carpenter's Tools", "Mason's Tools", "Smith's Tools", "Weaver's Tools"])
    expect(c.proficiencies.tools).toEqual(['Forgery Kit', "Carpenter's Tools", "Mason's Tools", "Smith's Tools"])
  })

  it('Musician: three instruments', () => {
    const { choices, character: c } = build({ backgroundId: 'background.Musician' })
    expect(req(choices, 'feat.background.tools').options.every((o) => o.id.startsWith('Musical Instrument'))).toBe(true)
    expect(c.proficiencies.tools.filter((t) => t.startsWith('Musical Instrument'))).toHaveLength(3)
  })

  it('Tough and Dwarven Toughness: hit points now and per level', () => {
    const { character: c } = build({ backgroundId: 'background.Tough', speciesId: dwarf.id })
    expect(c.manualValues.maxHp).toBe(10 + 2 + 2 + 1)
    expect(c.state.hpCurrent).toBe(15)
    expect(c.creator?.perLevelHp).toEqual([{ name: 'Tough', hp: 2 }, { name: 'Dwarven Toughness', hp: 1 }])
    const later = createBlankCharacter() // taken at character level 4: twice that
    later.manualValues = { ...later.manualValues, maxHp: 30, classes: [{ name: 'Brawler', subclass: '', level: 4, hitDie: 10 }] }
    applyFeat(later, 'Tough', {}, DATA)
    expect(later.manualValues.maxHp).toBe(38)
  })

  it('Alert: initiative bonus equal to the proficiency bonus, kept up at level up', () => {
    const { character: c } = build({ backgroundId: 'background.Alert' })
    expect(effect(c, 'Alert')?.modifiers).toEqual([{ target: 'initiative', op: 'add', value: 2 }])
    expect(initiativeBonus(c)).toBe(2 + 2)
    const plan = { ...planLevelUp(c, fighter, DATA), proficiencyBonus: 3 }
    const up = applyLevelUp(c, plan, { hp: { method: 'average', value: 6 }, picks: {}, asi: {}, notes: {} }, fighter).character
    expect(initiativeBonus(up)).toBe(2 + 3)
    expect(initiativeBonus(undoLevelUp(up)!)).toBe(2 + 2)
  })

  it('keeps a feat without automatic grants as text, with a note', () => {
    const { character: c, notes } = build()
    expect(effect(c, 'Lucky')?.description).toBe('Lucky text.')
    expect(notes.join(' ')).toMatch(/Lucky.*by hand/)
  })
})

describe('species grants', () => {
  it('Human: Skillful and Versatile, with the choices of the feat', () => {
    const { choices, character: c } = build({ speciesId: human.id }, { 'species.skills': ['arcana'], 'species.feat': ['feat.Skilled'], 'feat.species.skills': ['history', 'nature', 'religion'] })
    expect(req(choices, 'species.skills')).toMatchObject({ count: 1, step: 'species' })
    expect(req(choices, 'species.skills').options).toHaveLength(SKILLS.length)
    expect(req(choices, 'species.feat').options.map((o) => o.id)).not.toContain('feat.Lucky') // the background's, not repeatable
    expect(req(choices, 'species.feat').options.map((o) => o.id)).toContain('feat.Magic Initiate')
    expect(c.proficiencies.skills).toMatchObject({ arcana: 'proficient', history: 'proficient', nature: 'proficient', religion: 'proficient' })
    expect(effect(c, 'Skilled')).toBeDefined()
    expect(creationProblems(setPicks(choices, 'species.skills', ['history']), DATA).join(' ')).toContain('History')
    expect(pruneChoices({ ...choices, speciesId: plain.id }, DATA).picks['feat.species.skills']).toBeUndefined()
  })

  it('Elf Keen Senses: Insight, Perception or Survival', () => {
    const { choices, character: c } = build({ speciesId: elf.id }, { 'species.skills': ['survival'] })
    expect(req(choices, 'species.skills').options.map((o) => o.id)).toEqual(['insight', 'perception', 'survival'])
    expect(c.proficiencies.skills.survival).toBe('proficient')
  })

  it('legacy background: any Origin feat with its own choices, and the granted feat as text', () => {
    const { choices, character: c, notes } = build({ backgroundId: 'background.Relic', increases: { dex: 2, wis: 1 } }, { 'background.feat': ['feat.Musician'] })
    expect(req(choices, 'feat.background.tools').count).toBe(3)
    expect(c.proficiencies.tools.filter((t) => t.startsWith('Musical Instrument'))).toHaveLength(3)
    expect(effect(c, 'Old Gift')?.description).toContain('Relic')
    expect(notes.join(' ')).toContain('Old Gift')
    expect(pruneChoices(setPicks(choices, 'background.feat', ['feat.Lucky']), DATA).picks['feat.background.tools']).toBeUndefined()
  })
})

describe('class choices', () => {
  it('Fighting Style: pick a feat; Defense adds 1 Armor Class once, only in armour', () => {
    const { choices, character: c } = build()
    expect(req(choices, 'class.style').options.map((o) => o.label)).toEqual(['Defense', 'Archery'])
    expect(reqs(choices).filter((r) => r.count === 0)).toEqual([])
    expect(c.manualValues.armorClass).toBe(13) // leather 11 + Dex 2
    expect(armorClass(c)).toBe(14)
    const bare = build(optionB(fighter.id))
    expect(armorClass(bare.character)).toBe(12)
    expect(bare.notes.join(' ')).toContain('Defense')
  })

  it('another Fighting Style is recorded with a note', () => {
    const { character: c, notes } = build({}, { 'class.style': ['feat.Archery'] })
    expect(effect(c, 'Archery')).toBeDefined()
    expect(armorClass(c)).toBe(13)
    expect(notes.join(' ')).toMatch(/Archery.*by hand/)
  })

  it('Divine Order: Protector or a Thaumaturge cantrip', () => {
    const p = build({ classId: cleric.id }, { 'class.order': ['Protector'] })
    expect(p.character.proficiencies.weapons).toEqual(['Simple weapons', 'Martial weapons'])
    expect(p.character.proficiencies.armor).toEqual(['Light Armor', 'Heavy Armor'])
    expect(reqs(p.choices).map((r) => r.id)).not.toContain('class.orderCantrip')
    expect(reqs(p.choices).filter((r) => r.count === 0)).toEqual([])
    const t = build({ classId: cleric.id }, { 'class.order': ['Thaumaturge'] })
    expect(req(t.choices, 'class.orderCantrip')).toMatchObject({ count: 1, step: 'spells' })
    expect(t.character.spells.filter((s) => s.level === 0)).toHaveLength(2)
    expect(t.character.spells.filter((s) => s.markedBy === 'Divine Order')).toHaveLength(1)
    expect(preparedCounts(t.character, DATA.classes)).toMatchObject({ cantrips: 1, cantripMax: 1 })
    expect(effect(t.character, 'Divine Order choice')?.description).toContain('Thaumaturge')
    expect(t.notes.join(' ')).toMatch(/Thaumaturge.*Intelligence/)
    expect(t.character.proficiencies.armor).toEqual(['Light Armor'])
  })

  it('Primal Order: Warden or a Magician cantrip', () => {
    const w = build({ classId: druid.id }, { 'class.order': ['Warden'] })
    expect(w.character.proficiencies.weapons).toContain('Martial weapons')
    expect(w.character.proficiencies.armor).toEqual(['Light Armor', 'Medium Armor'])
    const m = build({ classId: druid.id }, { 'class.order': ['Magician'] })
    expect(m.character.spells.filter((s) => s.markedBy === 'Primal Order')).toHaveLength(1)
  })

  it('Expertise offers every skill chosen in this run, species and feat ones too', () => {
    const choices = complete({ classId: rogue.id, speciesId: human.id }, DATA, { 'species.feat': ['feat.Skilled'] })
    const offered = req(choices, 'class.sneak.1.expertise').options.map((o) => o.id)
    const chosen = ['athletics', 'intimidation', ...choices.skills, ...choices.speciesSkills, ...choices.picks['feat.species.skills'].filter((p) => SKILLS.some((s) => s.id === p))]
    expect([...offered].sort()).toEqual([...chosen].sort())
  })

  it('Wizard: a spellbook of six, of which the table number are prepared', () => {
    expect(classChoiceRequirements(wizard, DATA).map((r) => [r.id, r.count])).toEqual([['spellbook', 6]])
    const { choices, character: c } = build({ classId: wizard.id })
    expect(req(choices, 'class.wizard.1.prepared').options.map((o) => o.id)).toEqual(choices.picks['class.spellbook'])
    expect(c.spells.filter((s) => s.level === 1)).toHaveLength(6)
    expect(c.spells.filter((s) => s.level === 1 && s.prepared)).toHaveLength(4)
    const book = createBlankCharacter()
    applyClassChoices(book, wizard, { spellbook: ['spell.Veil'] }, DATA)
    expect(book.spells).toMatchObject([{ name: 'Veil', prepared: false }])
    const swapped = setPicks(choices, 'class.spellbook', ['spell.Veil', ...choices.picks['class.spellbook'].slice(1)])
    expect(pruneChoices(swapped, DATA).picks['class.wizard.1.prepared']).toHaveLength(3)
  })

  it('keeps Eldritch Invocations as a typed note', () => {
    const note = reqs(complete({ classId: warlock.id })).find((r) => r.prompt.startsWith('Eldritch Invocations'))!
    expect(note.count).toBe(0)
    const c = build({ classId: warlock.id, notes: { [note.id]: 'Pact of the Test' } }).character
    expect(c.customEffects.some((e) => e.description === 'Choice: Pact of the Test')).toBe(true)
  })

  it('Monk Martial Arts: Dexterity and at least 1d6 on Monk weapons', () => {
    const c = build(optionB(monk.id)).character
    const rows = Object.fromEntries(c.attacks.map((a) => [a.name, [a.ability, a.damage]]))
    // Str 16, Dex 14: Strength stays the better one
    expect(rows).toEqual({ Dagger: ['str', '1d6'], Club: ['str', '1d6'], Greatclub: ['str', '1d8'], Shortbow: ['dex', '1d4'] })
    const nimble = build({ ...optionB(monk.id), scores: { str: 8, dex: 15, con: 13, int: 12, wis: 14, cha: 10 } }).character
    expect(nimble.attacks.find((a) => a.name === 'Greatclub')?.ability).toBe('dex')
    const armoured = build({ classId: monk.id }).character
    expect(armoured.attacks[0]).toMatchObject({ name: 'Dagger', damage: '1d4' })
  })
})

const pack = join(process.cwd(), '..', 'data-pack', 'phb24')

describe.skipIf(!existsSync(pack))('creator grants on the real data pack', () => {
  const read = (f: string) => JSON.parse(readFileSync(join(pack, f), 'utf-8'))
  const load = (): CreatorData => {
    const items: ItemInfo[] = read('items.json').map((i: any) => item(i.name, { id: i.id, category: i.category, armor: i.armor, weapon: i.weapon, mastery: i.weapon?.mastery ?? null }))
    return {
      classes: read('classes.json'), subclasses: read('subclasses.json'),
      feats: read('feats.json').map((f: any) => ({ ...f, book: f.source.book, ruleset: f.source.ruleset, supersededBy: null })),
      spells: read('spells.json').map((s: any) => ({ ...s, ruleset: s.source.ruleset, book: s.source.book })),
      weapons: items.filter((i) => i.category === 'weapon'), items,
      species: read('species.json').map(toSpeciesInfo), backgrounds: read('backgrounds.json').map(toBackgroundInfo)
    }
  }
  const make = (data: CreatorData, classId: string, speciesName: string, backgroundName: string, preset: Record<string, string[]> = {}) => {
    const bg = data.backgrounds.find((b) => b.name === backgroundName)!
    const sp = data.species.find((s) => s.name === speciesName)!
    const choices = complete({ classId, speciesId: sp.id, backgroundId: bg.id, increases: { [bg.abilityOptions[0]]: 2, [bg.abilityOptions[1]]: 1 } }, data, preset)
    const label = `${classId} ${speciesName} ${backgroundName}`
    expect(creationProblems(choices, data), label).toEqual([])
    for (const r of creatorRequirements(choices, data)) expect(r.options.length, `${label} ${r.id}`).toBeGreaterThanOrEqual(r.count)
    return createCharacter(choices, data).character
  }

  it('creates each of the 12 classes with the first valid choice everywhere', () => {
    const data = load()
    expect(data.classes).toHaveLength(12)
    data.classes.forEach((cls, i) => {
      for (const [sp, bg] of [['Human', 'Acolyte'], ['Elf', data.backgrounds[i].name], ['Dwarf', 'Sage']]) make(data, cls.id, sp, bg)
    })
    const wiz = make(data, 'class.wizard.phb24', 'Elf', 'Sage')
    expect(wiz.spells.filter((s) => s.level === 1 && !s.alwaysPrepared)).toHaveLength(6)
    expect(preparedCounts(wiz, data.classes)).toMatchObject({ prepared: 4, preparedMax: 4, cantrips: 3, cantripMax: 3 })
  })

  it('gives every Origin feat and Fighting Style its choices', () => {
    const data = load()
    const origin = data.feats.filter((f) => f.category === 'Origin')
    expect(origin).toHaveLength(10)
    for (const f of origin.filter((x) => x.name !== 'Alert')) make(data, 'class.fighter.phb24', 'Human', 'Criminal', { 'species.feat': [f.id] })
    for (const f of data.feats.filter((x) => x.category === 'Fighting Style')) make(data, 'class.fighter.phb24', 'Orc', 'Soldier', { 'class.style': [f.id] })
    const crafter = featRequirements('Crafter', null, data)[0]
    expect(crafter.options).toHaveLength(8)
    expect(crafter.options.map((o) => o.id)).not.toContain("Alchemist's Supplies")
  })
})
