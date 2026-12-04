// What the creator applies from feats and level 1 class choices. Everything not listed here stays as feature text.

import type { FeatInfo, ItemInfo } from '../../api'
import { newId } from '../../character'
import { ABILITIES, SKILLS, TOOLS } from '../../coreRules'
import type { CharacterFile } from '../../schema/character'
import { mod } from '../abilities'
import { featEffect, proficiencyBonusForLevel, totalCharacterLevel, type ClassData, type FeatureData, type RulesData } from '../levelUp'
import { detailsFromSpell, spellKey } from '../spellData'
import { markAlwaysPrepared } from '../spellPrep'
import type { CreatorRequirement } from './build'
import { wornArmor } from './equipment'

type Picks = Record<string, string[]>
type Data = Pick<RulesData, 'feats' | 'spells'>

// Spells marked by these were chosen for a feat or class order, so no subclass list accounts for them.
export const SPELL_GRANT_SOURCES = ['Magic Initiate', 'Divine Order', 'Primal Order']
export const APPLIED_FEATS = ['Magic Initiate', 'Skilled', 'Crafter', 'Musician', 'Tough', 'Alert', 'Defense']
export const ARMOR_TOGGLE = 'wearing armor'

const HP_PER_LEVEL: Record<string, number> = { Tough: 2, 'Dwarven Toughness': 1 }
const MAGIC_LISTS = ['Cleric', 'Druid', 'Wizard']
const ORDERS: Record<string, Record<string, { armor?: string; cantrip?: boolean }>> = {
  'Divine Order': { Protector: { armor: 'Heavy Armor' }, Thaumaturge: { cantrip: true } },
  'Primal Order': { Magician: { cantrip: true }, Warden: { armor: 'Medium Armor' } }
}

const named = (id: string) => ({ id, label: id })
const findFeat = (data: Data, name: string): FeatInfo | undefined => {
  const matches = data.feats.filter((f) => spellKey(f.name) === spellKey(name))
  return matches.find((f) => f.ruleset === '2024') ?? matches[0]
}

function spellOptions(data: Data, list: string, level: number): CreatorRequirement['options'] {
  return data.spells.filter((s) => s.level === level && s.classLists.includes(list)).map((s) => ({ id: s.id, label: s.name, detail: s.text }))
}

// Ids are bare ('list', 'cantrips', ...): the creator prefixes them with where the feat came from.
// listName is the list a background names; without it the list is asked for and read from picks.
export function featRequirements(featName: string, listName: string | null, data: Data, picks: Picks = {}): CreatorRequirement[] {
  const ask = (id: string, step: CreatorRequirement['step'], prompt: string, count: number, options: CreatorRequirement['options']): CreatorRequirement =>
    ({ id, step, prompt: `${featName}: ${prompt}`, count, options })
  if (featName === 'Magic Initiate') {
    const list = listName ?? picks.list?.[0]
    return [
      ...(listName ? [] : [ask('list', 'spells', 'choose a spell list', 1, MAGIC_LISTS.map(named))]),
      ask('ability', 'spells', 'spellcasting ability for its spells', 1, ABILITIES.filter((a) => ['int', 'wis', 'cha'].includes(a.id)).map((a) => ({ id: a.id, label: a.name }))),
      ...(list ? [
        ask('cantrips', 'spells', `choose 2 ${list} cantrips`, 2, spellOptions(data, list, 0)),
        ask('spell', 'spells', `choose a level 1 ${list} spell`, 1, spellOptions(data, list, 1))
      ] : [])
    ]
  }
  if (featName === 'Skilled') {
    return [ask('skills', 'skills', 'choose 3 skills or tools', 3, [...SKILLS.map((s) => ({ id: s.id, label: s.name })), ...TOOLS.map(named)])]
  }
  if (featName === 'Crafter') {
    // Only the tools of the feat's own Fast Crafting table.
    const text = (findFeat(data, featName)?.text ?? '').replace(/’/g, "'")
    const artisan = TOOLS.slice(0, TOOLS.indexOf("Woodcarver's Tools") + 1)
    const listed = artisan.filter((t) => text.includes(t))
    return [ask('tools', 'skills', "choose 3 Artisan's Tools", 3, (listed.length ? listed : artisan).map(named))]
  }
  if (featName === 'Musician') return [ask('tools', 'skills', 'choose 3 instruments', 3, TOOLS.filter((t) => t.startsWith('Musical Instrument')).map(named))]
  return []
}

// Tough and Dwarven Toughness: that much for every character level so far, and again on each later one.
export function addPerLevelHp(c: CharacterFile, name: string): void {
  const hp = HP_PER_LEVEL[name]
  if (!hp) return
  c.creator ??= { speciesChoices: {} }
  c.creator.perLevelHp = [...(c.creator.perLevelHp ?? []), { name, hp }]
  if (c.manualValues.maxHp === null) return // not worked out yet: the creator adds perLevelHp itself
  const gain = hp * Math.max(1, totalCharacterLevel(c))
  c.manualValues.maxHp += gain
  c.state.hpCurrent += gain
}

// Adds the feat as a feature, and whatever of it the app can apply. picks uses the ids of featRequirements, plus 'list'.
export function applyFeat(c: CharacterFile, featName: string, picks: Picks, data: Data): void {
  const feat = findFeat(data, featName)
  const name = feat?.name ?? featName
  const effect = featEffect(name, feat ? `Feat (${feat.book})` : 'Feat', '')
  const chosen: string[] = []
  const p = c.proficiencies

  for (const id of [...(picks.skills ?? []), ...(picks.tools ?? [])]) {
    const skill = SKILLS.find((s) => s.id === id)
    if (!skill) p.tools = [...new Set([...p.tools, id])]
    else if (p.skills[id] !== 'expertise') p.skills[id] = 'proficient'
    chosen.push(skill?.name ?? id)
  }
  if (picks.list?.[0]) chosen.push(`${picks.list[0]} spell list`)
  for (const id of [...(picks.cantrips ?? []), ...(picks.spell ?? [])]) {
    const spell = data.spells.find((s) => s.id === id)
    if (!spell) continue
    markAlwaysPrepared(c, spell, name)
    chosen.push(spell.name)
  }
  const ability = ABILITIES.find((a) => a.id === picks.ability?.[0])
  if (ability) chosen.push(`spellcasting ability ${ability.name}`)

  if (name === 'Magic Initiate') effect.uses = { max: 1, used: 0, resetOn: 'long' } // the level 1 spell without a slot
  if (name === 'Alert') effect.modifiers = [{ target: 'initiative', op: 'add', value: proficiencyBonusForLevel(Math.max(1, totalCharacterLevel(c))) }]
  if (name === 'Defense') {
    // A modifier behind a switch: the stored Armor Class never includes it, so it is not counted twice.
    effect.modifiers = [{ target: 'ac', op: 'add', value: 1, when: ARMOR_TOGGLE }]
    c.state.toggles[ARMOR_TOGGLE] = true
  }
  effect.description = [chosen.length ? `Chosen: ${chosen.join(', ')}.` : '', feat?.text ?? ''].filter(Boolean).join('\n\n')
  c.customEffects.push(effect)
  addPerLevelHp(c, name)
}

const levelOne = (cls: ClassData, test: (f: FeatureData) => boolean) => cls.features.find((f) => f.level === 1 && test(f))
const orderOf = (cls: ClassData) => levelOne(cls, (f) => f.name in ORDERS)

// Level 1 choices that planLevelUp only knows as written notes. Ids are bare, as for feats.
export function classChoiceRequirements(cls: ClassData, data: Data, picks: Picks = {}): CreatorRequirement[] {
  const out: CreatorRequirement[] = []
  const ask = (id: string, step: CreatorRequirement['step'], prompt: string, count: number, options: CreatorRequirement['options']) =>
    out.push({ id, step, prompt, count, options })

  const styles = data.feats.filter((f) => f.category === 'Fighting Style' && !f.supersededBy)
  if (styles.length && levelOne(cls, (f) => f.name === 'Fighting Style')) {
    ask('style', 'class', 'Fighting Style: choose a feat', 1, styles.map((f) => ({ id: f.id, label: f.name, detail: f.text })))
  }
  const order = orderOf(cls)
  if (order) {
    ask('order', 'class', `${order.name}: choose a role`, 1, Object.keys(ORDERS[order.name]).map((id) => ({ id, label: id, detail: order.text })))
    if (ORDERS[order.name][picks.order?.[0] ?? '']?.cantrip) ask('orderCantrip', 'spells', `${order.name}: choose an extra ${cls.name} cantrip`, 1, spellOptions(data, cls.name, 0))
  }
  if (levelOne(cls, (f) => /starts with six level 1/i.test(f.text) && /spellbook/i.test(f.text))) {
    ask('spellbook', 'spells', 'Spellbook: choose six level 1 spells', 6, spellOptions(data, cls.name, 1))
  }
  return out
}

// picks uses the ids of classChoiceRequirements. Spellbook spells go in unprepared, so apply them after the prepared ones.
export function applyClassChoices(c: CharacterFile, cls: ClassData, picks: Picks, data: Data): void {
  const style = data.feats.find((f) => f.id === picks.style?.[0])
  if (style) applyFeat(c, style.name, {}, data)

  const order = orderOf(cls)
  const role = picks.order?.[0]
  const grant = order && role ? ORDERS[order.name][role] : undefined
  if (grant) {
    c.customEffects.push(featEffect(`${order!.name} choice`, `${cls.name} 1 (2024)`, `Chosen: ${role}.`))
    if (grant.armor) {
      c.proficiencies.weapons = [...new Set([...c.proficiencies.weapons, 'Martial weapons'])]
      c.proficiencies.armor = [...new Set([...c.proficiencies.armor, grant.armor])]
    }
    const cantrip = data.spells.find((s) => s.id === picks.orderCantrip?.[0])
    // Marked always prepared so that it does not use up one of the class table's cantrips.
    if (grant.cantrip && cantrip) markAlwaysPrepared(c, cantrip, order!.name)
  }

  for (const id of picks.spellbook ?? []) {
    const spell = data.spells.find((s) => s.id === id)
    if (!spell || c.spells.some((s) => spellKey(s.name) === spellKey(spell.name))) continue
    c.spells.push({ id: newId(), spellId: spell.id, name: spell.name, level: spell.level ?? 1, prepared: false, notes: '', details: detailsFromSpell(spell) })
  }
}

// Monk weapons (Simple Melee, and Light Martial Melee), unarmored and without a Shield: Dexterity if better, and at least a d6.
export function applyMartialArts(c: CharacterFile, items: ItemInfo[]): void {
  if (!c.customEffects.some((e) => e.name === 'Martial Arts' && e.source.startsWith('Monk')) || wornArmor(c, items).length) return
  for (const attack of c.attacks) {
    const weapon = items.find((i) => i.name === attack.name)?.weapon
    if (weapon?.kind !== 'Melee' || !(weapon.group === 'Simple' || (weapon.group === 'Martial' && weapon.properties?.includes('Light')))) continue
    if (mod(c, 'dex') > mod(c, 'str')) attack.ability = 'dex'
    // shortcut: the die stays at the level 1 size on later levels; grow it in level up if players ask.
    if (/^1d[1-5]$|^1$/.test(attack.damage)) attack.damage = '1d6'
    attack.notes = 'Martial Arts'
  }
}
