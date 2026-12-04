// Starting equipment: the "Choose A or B" text of a class or background, and what picking an option puts on the sheet.

import type { ItemInfo } from '../../api'
import { newId } from '../../character'
import type { CharacterFile } from '../../schema/character'
import { mod } from '../abilities'

export interface EquipmentOption {
  label: string
  items: { name: string; quantity: number; item: ItemInfo | null }[]
  gp: number
}

type Entry = EquipmentOption['items'][number]

// Words the books print where the tool picked elsewhere belongs.
const TOOL_PLACEHOLDER = /\(same as above\)|\(one of your choice\)|\(any\)|of your choice\b|chosen for the tool proficiency above/i

const plain = (name: string) => name.toLowerCase().replace(/’/g, "'").replace(/\s+/g, ' ').trim()

// "Fine Clothes" and "Iron Pot" are listed as "Clothes, Fine" and "Pot, Iron"; counted items are printed in the plural.
function findItem(name: string, items: ItemInfo[]): ItemInfo | null {
  const words = plain(name)
  const tries = [words, words.replace(/^(.+) (\S+)$/, '$2, $1')]
  for (const t of [...tries, ...tries.map((x) => x.replace(/s$/, '')), ...tries.map((x) => x.replace(/es$/, ''))]) {
    const hit = items.find((i) => plain(i.name) === t)
    if (hit) return hit
  }
  return null
}

function readEntry(printed: string, items: ItemInfo[]): Entry {
  const text = printed.replace(/’/g, "'")
  const counted = text.match(/^(\d+) (.+)$/) ?? text.match(/^(.+) \((\d+) (?:sheets|flasks)\)$/)
  if (counted) {
    const [count, name] = /^\d/.test(counted[1]) ? [counted[1], counted[2]] : [counted[2], counted[1]]
    const item = findItem(name, items)
    return item ? { name: item.name, quantity: Number(count), item } : { name, quantity: Number(count), item: null }
  }
  const exact = findItem(text, items)
  if (exact) return { name: exact.name, quantity: 1, item: exact }
  // "Arcane Focus (Quarterstaff)" is also that weapon; "Book (prayers)" is a Book. Both keep the printed name.
  const parts = text.match(/^(.+?) \((.+)\)$/)
  const inner = parts ? findItem(parts[2], items) : null
  const base = parts?.[1] ?? text.replace(/ of your choice$/i, '')
  const name = text.charAt(0).toUpperCase() + text.slice(1)
  return { name, quantity: 1, item: inner?.weapon ? inner : findItem(base, items) }
}

function readOption(label: string, body: string, items: ItemInfo[]): EquipmentOption {
  const option: EquipmentOption = { label, items: [], gp: 0 }
  const list = body.trim().replace(/[;,.]?\s*(\bor)?$/, '')
  for (const segment of list.split(/,\s*(?![^()]*\))/)) {
    let text = segment.trim().replace(/^and /i, '')
    const gold = text.match(/^(\d+) ?GP$/i) ?? text.match(/^an? pouch containing (\d+) ?gp$/i)
    if (gold) {
      option.gp += Number(gold[1])
      if (!/pouch/i.test(text)) continue
      text = 'Pouch'
    }
    text = text.replace(/^(?:a set of|an?) /i, '')
    if (text) option.items.push(readEntry(text, items))
  }
  return option
}

// "Choose A or B: (A) ...; or (B) 50 GP". An older-style list has no letters and is a single option.
export function parseEquipment(text: string, items: ItemInfo[]): EquipmentOption[] {
  if (!text.trim()) return []
  const parts = text.split(/\(([A-C])\)/)
  if (parts.length === 1) return [readOption('A', text, items)]
  const options: EquipmentOption[] = []
  for (let i = 1; i < parts.length; i += 2) options.push(readOption(parts[i], parts[i + 1], items))
  return options
}

// Reads the printed forms: "Simple and Martial weapons", "Martial weapons that have the Finesse or Light property",
// and single weapons by name.
function isProficient(proficiencies: string[], weapon: ItemInfo): boolean {
  return proficiencies.some((printed) => {
    const text = plain(printed)
    if (text.split(/,\s*|\s+and\s+/).some((n) => n === plain(weapon.name) || n === `${plain(weapon.name)}s`)) return true
    return [...text.matchAll(/(simple|martial)(?:(?!simple|martial).)*/g)].some(([clause, group]) => {
      if (group !== weapon.weapon?.group?.toLowerCase()) return false
      const needed = clause.match(/that have the (.+?) propert/)?.[1].split(/\s+or\s+|,\s*/)
      return !needed || (weapon.weapon.properties ?? []).some((p) => needed.some((n) => plain(p).startsWith(n)))
    })
  })
}

function addAttack(c: CharacterFile, item: ItemInfo): void {
  const weapon = item.weapon
  if (!weapon?.damage || c.attacks.some((a) => a.name === item.name)) return
  const properties = weapon.properties ?? []
  const finesse = properties.includes('Finesse')
  const ability = finesse ? (mod(c, 'dex') > mod(c, 'str') ? 'dex' : 'str') : weapon.kind === 'Ranged' ? 'dex' : 'str'
  c.attacks.push({
    id: newId(), name: item.name, ability, proficient: isProficient(c.proficiencies.weapons, item), attackBonusExtra: 0,
    damage: weapon.damage, damageType: weapon.damageType ?? '', addAbilityToDamage: true, damageBonusExtra: 0,
    mastery: item.mastery ?? '', range: properties.join(' ').match(/Range (\d+\/\d+)/)?.[1] ?? '', notes: ''
  })
}

// The armor and shields the character has equipped.
export function wornArmor(c: CharacterFile, items: ItemInfo[]) {
  return c.inventory
    .filter((row) => row.equipped)
    .map((row) => (items.find((i) => i.id === row.itemId) ?? findItem(row.name, items))?.armor)
    .filter((a) => a != null && typeof a.baseAC === 'number')
    .map((a) => a!)
}

// Armor Class from worn armor and shield, or Unarmored Defense. Null when there is nothing to work from.
export function armorClassFrom(c: CharacterFile, items: ItemInfo[]): number | null {
  const worn = wornArmor(c, items)
  const shield = Math.max(0, ...worn.filter((a) => a.bonus).map((a) => a.baseAC!))
  const dex = mod(c, 'dex')
  const body = worn.filter((a) => !a.bonus).map((a) => a.baseAC! + (a.addsDex ? Math.min(dex, a.dexCap ?? dex) : 0))
  if (body.length) return Math.max(...body) + shield
  const has = (cls: string) => c.customEffects.some((e) => e.name === 'Unarmored Defense' && e.source.startsWith(cls))
  const unarmored: number[] = []
  if (has('Barbarian')) unarmored.push(10 + dex + mod(c, 'con') + shield)
  if (has('Monk') && !shield) unarmored.push(10 + dex + mod(c, 'wis'))
  if (!unarmored.length && !shield) return null
  return Math.max(10 + dex + shield, ...unarmored)
}

// `items` is the whole item list; it is only needed to give a chosen tool its weight.
export function applyEquipment(c: CharacterFile, option: EquipmentOption, toolChoice?: string, items: ItemInfo[] = []): void {
  const added: ItemInfo[] = []
  for (const entry of option.items) {
    let { name, item } = entry
    if (toolChoice && TOOL_PLACEHOLDER.test(name)) {
      name = toolChoice
      item = readEntry(toolChoice, item ? [...items, item] : items).item
    }
    c.inventory.push({ id: newId(), itemId: item?.id ?? null, name, quantity: entry.quantity, weight: item?.weight ?? 0, equipped: !!item?.armor, attuned: false, notes: '' })
    if (item) {
      added.push(item)
      addAttack(c, item)
    }
  }
  c.coins.gp += option.gp
  const ac = armorClassFrom(c, [...items, ...added])
  // An option without armor must not overwrite a number worked out from armor this call may not know about.
  if (ac !== null && (added.some((i) => i.armor) || c.manualValues.armorClass === null)) c.manualValues.armorClass = ac
}
