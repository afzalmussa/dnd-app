import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ItemInfo } from '../../src/shared/api'
import { applyEquipment, armorClassFrom, parseEquipment } from '../../src/shared/rules/creator/equipment'
import type { CharacterFile } from '../../src/shared/schema/character'
import { makeCharacter } from './helpers'

const item = (name: string, extra: Partial<ItemInfo> = {}): ItemInfo => ({
  id: `item.${name}`, name, category: 'gear', weight: 1, mastery: null, rarity: null, attunement: false, charges: null, cost: null, book: 'phb24', ruleset: '2024', ...extra
})
const weapon = (name: string, group: string, kind: string, properties: string[]) =>
  item(name, { category: 'weapon', mastery: 'Nick', weapon: { group, kind, damage: '1d6', damageType: 'Piercing', properties } })
const armor = (name: string, baseAC: number, addsDex: boolean, dexCap: number | null = null, bonus = false) =>
  item(name, { category: 'armor', armor: { baseAC, addsDex, dexCap, bonus } })

const ITEMS = [
  weapon('Dagger', 'Simple', 'Melee', ['Finesse', 'Light', 'Thrown (Range 20/60)']),
  weapon('Greatsword', 'Martial', 'Melee', ['Heavy', 'Two-Handed']),
  weapon('Flail', 'Martial', 'Melee', []),
  weapon('Javelin', 'Simple', 'Melee', ['Thrown (Range 30/120)']),
  weapon('Scimitar', 'Martial', 'Melee', ['Finesse', 'Light']),
  weapon('Longbow', 'Martial', 'Ranged', ['Ammunition (Range 150/600; Arrow)', 'Heavy']),
  weapon('Quarterstaff', 'Simple', 'Melee', ['Versatile (1d8)']),
  armor('Chain Mail', 16, false), armor('Leather Armor', 11, true), armor('Half Plate Armor', 15, true, 2), armor('Shield', 2, false, null, true),
  item('Clothes, Traveler\'s'), item('Pot, Iron'), item('Pouch'), item('Arcane Focus'), item('Robe'), item('Parchment'),
  item('Gaming Set', { category: 'tool', weight: null }), item('Smith\'s Tools', { category: 'tool', weight: 8 }), item('Healer\'s Kit')
]

const FIGHTER = 'Choose A, B, or C: (A) Chain Mail, Greatsword, Flail, 8 Javelins, Dungeoneer\'s Pack, and 4 GP; (B) Studded Leather Armor, Scimitar, Shortsword, Longbow, 20 Arrows, Quiver, Dungeoneer\'s Pack, and 11 GP; or (C) 155 GP'
const WIZARD = 'Choose A or B: (A) 2 Daggers, Arcane Focus (Quarterstaff), Robe, Spellbook, Scholar\'s Pack, and 5 GP; or (B) 55 GP'

describe('parseEquipment', () => {
  it('splits the Fighter text into three options', () => {
    const options = parseEquipment(FIGHTER, ITEMS)
    expect(options.map((o) => [o.label, o.gp])).toEqual([['A', 4], ['B', 11], ['C', 155]])
    expect(options[2].items).toEqual([])
    expect(options[0].items.find((i) => i.name === 'Javelin')?.quantity).toBe(8)
  })

  it('reads counts and a focus that is also a weapon', () => {
    const [a] = parseEquipment(WIZARD, ITEMS)
    expect(a.gp).toBe(5)
    expect(a.items[0]).toMatchObject({ name: 'Dagger', quantity: 2 })
    expect(a.items[1]).toMatchObject({ name: 'Arcane Focus (Quarterstaff)', quantity: 1, item: { name: 'Quarterstaff' } })
    expect(a.items[3]).toEqual({ name: 'Spellbook', quantity: 1, item: null })
  })

  it('matches reversed names and keeps the names it cannot count or find', () => {
    const [a] = parseEquipment('Choose A or B: (A) Traveler\'s Clothes, Iron Pot, 2 Pouches, 20 Arrows, Book (prayers), Healer’s Kit, Parchment (10 sheets), 8 GP; or (B) 50 GP', ITEMS)
    expect(a.items.map((i) => [i.name, i.quantity, i.item?.name ?? null])).toEqual([
      ['Clothes, Traveler\'s', 1, 'Clothes, Traveler\'s'], ['Pot, Iron', 1, 'Pot, Iron'], ['Pouch', 2, 'Pouch'], ['20 Arrows', 1, null],
      ['Book (prayers)', 1, null], ['Healer\'s Kit', 1, 'Healer\'s Kit'], ['Parchment', 10, 'Parchment']
    ])
  })

  it('reads an older-style list as one option', () => {
    const [only, ...more] = parseEquipment('A set of traveler\'s clothes, a small stone, and a pouch containing 10 gp', ITEMS)
    expect(more).toEqual([])
    expect(only.gp).toBe(10)
    expect(only.items.map((i) => i.name)).toEqual(['Clothes, Traveler\'s', 'Small stone', 'Pouch'])
    expect(parseEquipment('', ITEMS)).toEqual([])
  })
})

const apply = (c: CharacterFile, text: string, option = 0, tool?: string) => applyEquipment(c, parseEquipment(text, ITEMS)[option], tool, ITEMS)

describe('applyEquipment', () => {
  it('adds rows, gold, attacks and worn armour', () => {
    const c = makeCharacter((x) => { x.proficiencies.weapons = ['Simple and Martial weapons']; x.abilityScores.str = 16; x.coins.gp = 2 })
    apply(c, FIGHTER)
    expect(c.coins.gp).toBe(6)
    expect(c.inventory.map((r) => [r.name, r.quantity, r.equipped])).toEqual([
      ['Chain Mail', 1, true], ['Greatsword', 1, false], ['Flail', 1, false], ['Javelin', 8, false], ['Dungeoneer\'s Pack', 1, false]
    ])
    expect(c.inventory[0]).toMatchObject({ itemId: 'item.Chain Mail', weight: 1 })
    expect(c.attacks.map((a) => [a.name, a.ability, a.proficient, a.mastery])).toEqual([
      ['Greatsword', 'str', true, 'Nick'], ['Flail', 'str', true, 'Nick'], ['Javelin', 'str', true, 'Nick']
    ])
    expect(c.attacks[2]).toMatchObject({ damage: '1d6', damageType: 'Piercing', range: '30/120', addAbilityToDamage: true })
    expect(c.manualValues.armorClass).toBe(16)
    // a background added afterwards leaves the armour class alone and lists a weapon once
    applyEquipment(c, parseEquipment('Choose A or B: (A) Javelin, Robe, 8 GP; or (B) 50 GP', ITEMS)[0])
    expect(c.manualValues.armorClass).toBe(16)
    expect(c.attacks).toHaveLength(3)
    expect(c.coins.gp).toBe(14)
  })

  it('uses Dexterity for ranged weapons and the better score for Finesse', () => {
    const c = makeCharacter((x) => { x.abilityScores.str = 8; x.abilityScores.dex = 16 })
    apply(c, FIGHTER, 1)
    expect(c.attacks.map((a) => [a.name, a.ability])).toEqual([['Scimitar', 'dex'], ['Longbow', 'dex']])
    const strong = makeCharacter((x) => { x.abilityScores.str = 18 })
    apply(strong, WIZARD)
    expect(strong.attacks.map((a) => [a.name, a.ability])).toEqual([['Dagger', 'str'], ['Quarterstaff', 'str']])
    expect(strong.manualValues.armorClass).toBeNull()
  })

  it.each([
    [['Simple weapons'], ['Dagger']],
    [['Martial Weapons'], ['Scimitar', 'Longbow', 'Greatsword']],
    [['Simple and Martial weapons'], ['Dagger', 'Scimitar', 'Longbow', 'Greatsword']],
    [['Simple weapons and Martial weapons that have the Light property'], ['Dagger', 'Scimitar']],
    [['Simple weapons and Martial weapons that have the Finesse or Light property'], ['Dagger', 'Scimitar']],
    [['Longbows', 'Greatsword'], ['Longbow', 'Greatsword']],
    [[], []]
  ])('reads weapon proficiencies %j', (weapons, expected) => {
    const c = makeCharacter((x) => { x.proficiencies.weapons = weapons })
    apply(c, 'Choose A or B: (A) Dagger, Scimitar, Longbow, Greatsword, 1 GP; or (B) 5 GP')
    expect(c.attacks.filter((a) => a.proficient).map((a) => a.name)).toEqual(expected)
  })

  it('puts the chosen tool in place of "(same as above)"', () => {
    const c = makeCharacter()
    apply(c, 'Choose A or B: (A) Artisan\'s Tools (same as above), 1 GP; or (B) 5 GP', 0, 'Smith\'s Tools')
    apply(c, 'Choose A or B: (A) Gaming Set (same as above), 1 GP; or (B) 5 GP', 0, 'Gaming Set (Dice)')
    apply(c, 'Choose A or B: (A) Artisan\'s Tools or Musical Instrument chosen for the tool proficiency above, 1 GP; or (B) 5 GP', 0, 'Smith\'s Tools')
    expect(c.inventory.map((r) => [r.name, r.itemId, r.weight])).toEqual([
      ['Smith\'s Tools', 'item.Smith\'s Tools', 8], ['Gaming Set (Dice)', 'item.Gaming Set', 0], ['Smith\'s Tools', 'item.Smith\'s Tools', 8]
    ])
  })
})

describe('armorClassFrom', () => {
  const wearing = (names: string[], change: (c: CharacterFile) => void = () => {}) =>
    makeCharacter((c) => {
      c.inventory = names.map((name) => ({ id: name, itemId: `item.${name}`, name, quantity: 1, weight: 0, equipped: true, attuned: false, notes: '' }))
      change(c)
    })
  const unarmored = (cls: string) => (c: CharacterFile) => {
    c.customEffects.push({ id: 'u', name: 'Unarmored Defense', kind: 'feature', source: `${cls} 1 (2024)`, description: '', activation: 'passive', active: true, uses: null, modifiers: [], triggers: [], duration: { type: 'permanent' } })
  }

  it('adds armour, Dexterity and a shield', () => {
    expect(armorClassFrom(wearing(['Chain Mail', 'Shield'], (c) => { c.abilityScores.dex = 16 }), ITEMS)).toBe(18)
    expect(armorClassFrom(wearing(['Leather Armor'], (c) => { c.abilityScores.dex = 16 }), ITEMS)).toBe(14)
    expect(armorClassFrom(wearing(['Half Plate Armor'], (c) => { c.abilityScores.dex = 18 }), ITEMS)).toBe(17)
    expect(armorClassFrom(wearing(['Shield'], (c) => { c.abilityScores.dex = 14 }), ITEMS)).toBe(14)
  })

  it('uses Unarmored Defense without armour', () => {
    const barbarian = (c: CharacterFile) => { c.abilityScores.dex = 14; c.abilityScores.con = 16; unarmored('Barbarian')(c) }
    expect(armorClassFrom(wearing([], barbarian), ITEMS)).toBe(15)
    expect(armorClassFrom(wearing(['Shield'], barbarian), ITEMS)).toBe(17)
    const monk = (c: CharacterFile) => { c.abilityScores.dex = 16; c.abilityScores.wis = 14; unarmored('Monk')(c) }
    expect(armorClassFrom(wearing([], monk), ITEMS)).toBe(15)
    expect(armorClassFrom(wearing(['Shield'], monk), ITEMS)).toBe(15) // a Monk with a Shield loses it: 10 + 3 + 2
    expect(armorClassFrom(wearing(['Leather Armor'], monk), ITEMS)).toBe(14)
  })

  it('is null with nothing to work from', () => {
    expect(armorClassFrom(makeCharacter(), ITEMS)).toBeNull()
    const carried = wearing(['Chain Mail'], (c) => { c.inventory[0].equipped = false })
    expect(armorClassFrom(carried, ITEMS)).toBeNull()
  })
})

const pack = join(process.cwd(), '..', 'data-pack', 'phb24')

describe.skipIf(!existsSync(pack))('starting equipment in the real data pack', () => {
  const read = (f: string) => JSON.parse(readFileSync(join(pack, f), 'utf-8'))

  it('every class and background has options, the last one gold', () => {
    const items: ItemInfo[] = read('items.json').map((i: any) => item(i.name, { id: i.id, category: i.category, armor: i.armor, weapon: i.weapon }))
    const texts: [string, string][] = [...read('classes.json').map((c: any) => [c.name, c.startingEquipment]), ...read('backgrounds.json').map((b: any) => [b.name, b.equipment])]
    expect(texts).toHaveLength(28)
    const unmatched = new Set<string>()
    for (const [name, text] of texts) {
      const options = parseEquipment(text, items)
      expect(options.length, name).toBeGreaterThanOrEqual(2)
      expect(options.at(-1)!.gp, name).toBeGreaterThan(0)
      expect(options.at(-1)!.items, name).toEqual([])
      for (const o of options) for (const i of o.items) if (!i.item) unmatched.add(i.name)
    }
    expect([...unmatched].sort()).toEqual([
      '20 Arrows', '20 Bolts', 'Artisan\'s Tools (same as above)', 'Artisan\'s Tools or Musical Instrument chosen for the tool proficiency above', 'Spellbook'
    ])
  })
})
