// Turns what was read from an Aurora Builder PDF sheet into a character. Class and subclass features
// and spell details come from the book data; species traits, feats, items, spells and live numbers
// come from the sheet. Anything that could not be worked out is listed in the Session Notes.

import { createBlankCharacter, newId } from '../character'
import { ABILITIES, SKILLS } from '../coreRules'
import type { Ability, CharacterFile, CustomEffect } from '../schema/character'
import type { Modifier } from '../schema/effects'
import { formatBonus, mod, proficiencyBonus, saveBonus, skillBonus } from './abilities'
import { classFeatureEffect, subclassFeatureEffect, type RulesData } from './levelUp'
import { detailsFromSpell, spellKey } from './spellData'
import { findSubclass } from './spellPrep'

export interface TextPiece { text: string; x: number; y: number; size: number } // y = baseline from the page top, in points

export interface AuroraSheet {
  fields: Record<string, string> // filled form fields by name
  page1: TextPiece[] // the text printed on page 1: traits, features and proficiencies are not form fields
}

const BOXES = { traits: [218, 405, 396, 585], features: [405, 125, 586, 635], proficiencies: [405, 652, 586, 756] }

// The paragraphs of one box: lines top to bottom, a new paragraph after a blank line.
export function paragraphs(pieces: TextPiece[], [x0, y0, x1, y1]: number[]): string[] {
  const inside = pieces.filter((p) => p.x >= x0 && p.x < x1 && p.y >= y0 && p.y < y1).sort((a, b) => a.y - b.y || a.x - b.x)
  const lines: { y: number; size: number; parts: TextPiece[] }[] = []
  for (const p of inside) {
    const last = lines[lines.length - 1]
    if (last && p.y - last.y < 2) last.parts.push(p)
    else lines.push({ y: p.y, size: p.size, parts: [p] })
  }
  const result: string[] = []
  lines.forEach((line, i) => {
    const text = line.parts.sort((a, b) => a.x - b.x).map((p) => p.text).join('').replace(/\s+/g, ' ').trim()
    if (!text) return
    if (!result.length || line.y - lines[i - 1].y > line.size * 1.6) result.push(text)
    else result[result.length - 1] += ` ${text}`
  })
  return result
}

const named = (paragraph: string) => {
  const m = paragraph.match(/^(.{2,70}?)\.(?:\s+(.*))?$/)
  return m ? { name: m[1].trim(), text: (m[2] ?? '').trim() } : null
}

const num = (text: string | undefined, fallback = 0) => {
  const m = text?.replace(/\s/g, '').match(/[+-]?\d+/)
  return m ? Number(m[0]) : fallback
}

const baseKey = (name: string) => spellKey(name.replace(/\(.*?\)/g, ''))

function sheetEffect(name: string, text: string, source: string, kind: CustomEffect['kind']): CustomEffect {
  const uses = name.match(/(\d+)\s*\/\s*(Short|Long) Rest/i)
  return {
    id: newId(), name, kind, source, description: text, activation: /bonus action/i.test(name) ? 'bonus' : /reaction/i.test(name) ? 'reaction' : /\baction/i.test(name) ? 'action' : 'passive',
    active: true, uses: uses ? { max: Number(uses[1]), used: 0, resetOn: uses[2].toLowerCase() as 'short' | 'long' } : null,
    modifiers: [], triggers: [], duration: { type: 'permanent' }
  }
}

// "Level 3 Elf Fighter, Champion", "Elf (Wood) Paladin, Oath of X", "Elf Warlock | Patron": the level and the comma vary.
function readBuild(build: string, hitDice: string, data: RulesData) {
  const level = num(build.match(/^Level\s+\d+/i)?.[0], num(hitDice.match(/\d+(?=d)/)?.[0], 1))
  const rest = build.replace(/^Level\s+\d+\s+/i, '').trim()
  const found = data.classes
    .map((cls) => ({ cls, at: rest.search(new RegExp(`\\b${cls.name}\\b`, 'i')) }))
    .filter((x) => x.at >= 0)
    .sort((a, b) => a.at - b.at)
  if (!found.length) {
    const [head, subclass = ''] = rest.split(/\s*[,|]\s*/)
    const words = head.split(/\s+/)
    return { level, species: words.slice(0, -1).join(' '), className: words[words.length - 1] ?? '', subclass, cls: undefined, several: false }
  }
  const { cls, at } = found[0]
  const subclass = rest.slice(at + cls.name.length).replace(/^[\s,|(]+/, '').replace(/\)$/, '').trim()
  return { level, species: rest.slice(0, at).trim(), className: cls.name, subclass, cls, several: found.length > 1 }
}

export function characterFromAurora(sheet: AuroraSheet, data: RulesData): CharacterFile {
  const f = sheet.fields
  if (!f.details_character_name && !f.details_build) throw new Error('This PDF has no filled-in Aurora Builder fields.')
  const c = createBlankCharacter()
  const check: string[] = [] // things the player should look at
  const build = readBuild(f.details_build ?? '', f.details_hd ?? '', data)
  const { cls, level } = build
  c.name = (f.details_character_name ?? 'Imported character').replace(/\s+/g, ' ').trim()
  c.player = f.details_player ?? ''
  c.speciesName = build.species
  c.backgroundName = f.details_background ?? ''
  const hitDie = cls?.hitDie ?? num(f.details_hd?.match(/d\d+/)?.[0].slice(1), 8)
  const sub = cls && build.subclass ? findSubclass(data.subclasses, cls.id, build.subclass) : undefined
  c.manualValues.classes = [{ name: build.className, subclass: build.subclass, level, hitDie }]
  if (!cls) check.push(`Class "${build.className}" is not in the book data: check class, level and hit die.`)
  if (build.several) check.push(`The sheet lists more than one class ("${f.details_build}"). Only ${build.className} was set up: fix the classes by hand.`)
  if (cls && build.subclass && !sub) check.push(`Subclass "${build.subclass}" is not in the book data; its features are the ones printed on the sheet.`)

  // Aurora can print either number in the large box; the signed one is the modifier.
  for (const a of ABILITIES) {
    const pair = [f[`details_${a.id}_score`], f[`details_${a.id}_modifier`]]
    c.abilityScores[a.id] = num(pair.find((v) => v && !/^[+-]/.test(v.trim())), 10)
  }
  c.manualValues.proficiencyBonus = num(f.details_proficiency_bonus, 2)
  c.manualValues.armorClass = f.details_armor_class ? num(f.details_armor_class) : null
  c.manualValues.maxHp = f.details_hp_max ? num(f.details_hp_max) : null
  c.manualValues.speed = num(f.details_speed_walking, 30)
  c.manualValues.initiativeBonus = f.details_initiative ? num(f.details_initiative) - mod(c, 'dex') : 0
  const hpText = f.details_hp_current ?? ''
  c.state.hpCurrent = num(hpText.replace(/\+\s*\d+/, ''), c.manualValues.maxHp ?? 0)
  c.state.tempHp = num(f.details_hp_temp, num(hpText.match(/\+\s*\d+/)?.[0]))

  c.proficiencies.savingThrows = ABILITIES.filter((a) => f[`details_${a.id}_save_proficiency`] === 'Yes').map((a) => a.id)
  const skillField = (id: string) => `details_${id.replace(/[^a-z]/gi, '').toLowerCase()}`
  for (const s of SKILLS) {
    if (f[`${skillField(s.id)}_expertise`] === 'Yes') c.proficiencies.skills[s.id] = 'expertise'
    else if (f[`${skillField(s.id)}_proficiency`] === 'Yes') c.proficiencies.skills[s.id] = 'proficient'
  }
  const lists: Record<string, 'armor' | 'weapons' | 'tools' | 'languages'> = { 'Armor Proficiencies': 'armor', 'Weapon Proficiencies': 'weapons', 'Tool Proficiencies': 'tools', Languages: 'languages' }
  for (const p of paragraphs(sheet.page1, BOXES.proficiencies).map(named)) {
    const key = p && lists[p.name]
    if (key) c.proficiencies[key] = p.text.replace(/Crossbow, /g, 'Crossbow|').split(/,\s*/).map((x) => x.replace('|', ', ').trim()).filter((x) => x && !/^[-–−]$/.test(x))
  }
  c.senses = (f.details_vision ?? '').split(/,\s*/).filter(Boolean)

  // Features: the 2024 class and subclass features, then whatever else the sheet prints.
  const fromBooks = new Map<string, CustomEffect>()
  const addBook = (name: string, effect: CustomEffect) => {
    const key = baseKey(name)
    if (/abilityscoreimprovement|epicboon|subclass(feature)?$/.test(key) || fromBooks.has(key)) return
    fromBooks.set(key, effect)
    c.customEffects.push(effect)
  }
  if (cls) {
    const row = cls.progression.find((r) => r.level === level)
    for (const x of cls.features.filter((x) => x.level <= level)) addBook(x.name, classFeatureEffect(cls.name, x, row))
  }
  if (sub) for (const x of sub.features.filter((x) => x.level !== null && x.level <= level)) addBook(x.name, subclassFeatureEffect(sub, x))

  const fromSheet = (box: number[], source: string, kind: CustomEffect['kind']) => {
    let last: CustomEffect | undefined
    for (const text of paragraphs(sheet.page1, box)) {
      const p = named(text)
      if (!p) { // the rest of the paragraph before
        if (last) last.description += `\n\n${text}`
        continue
      }
      const effect = sheetEffect(p.name, p.text, source, kind)
      const book = fromBooks.get(baseKey(p.name))
      if (book) {
        if (!book.uses && effect.uses) book.uses = effect.uses
        // For features that are a choice, the sheet says which option was picked.
        if (p.text && /fightingstyle|eldritchinvocations|metamagic|maneuvers/.test(baseKey(p.name))) book.description = `On your sheet: ${p.text}

${book.description}`
        last = undefined
      } else {
        c.customEffects.push(effect)
        last = effect
      }
    }
  }
  fromSheet(BOXES.traits, 'Species trait (imported sheet)', 'trait')
  fromSheet(BOXES.features, 'Imported sheet', 'feature')

  // Attacks: pick the ability that explains the printed attack bonus best.
  for (let i = 1; i <= 6; i++) {
    const name = f[`details_attack${i}_weapon`]
    if (!name) continue
    const range = f[`details_attack${i}_range`] ?? ''
    const printed = (f[`details_attack${i}_attack`] ?? '').replace(/1d20/i, '')
    const damage = (f[`details_attack${i}_damage`] ?? '').match(/(\d+d\d+|\d+)\s*([+-]\s*\d+)?\s*(.*)/)
    const options: Ability[] = range.includes('/') ? ['dex', 'str'] : ['str', 'dex']
    if (c.spellcasting.ability) options.push(c.spellcasting.ability)
    const bonus = num(printed)
    const gap = (a: Ability) => (/\d/.test(printed) ? Math.abs(bonus - mod(c, a) - proficiencyBonus(c)) : 0)
    const ability = options.reduce((best, a) => (gap(a) < gap(best) ? a : best))
    const flat = num(damage?.[2])
    c.attacks.push({
      id: newId(), name, ability, proficient: true,
      attackBonusExtra: /\d/.test(printed) ? bonus - mod(c, ability) - proficiencyBonus(c) : 0,
      damage: damage?.[1] ?? '', damageType: (damage?.[3] ?? '').trim().toLowerCase(),
      addAbilityToDamage: flat !== 0, damageBonusExtra: flat ? flat - mod(c, ability) : 0,
      mastery: '', range, notes: f[`details_attack${i}_description`] ?? ''
    })
  }

  // Spells
  for (const [key, value] of Object.entries(f)) {
    const ability = key.match(/^spellcasting_ability:(.+):1$/)
    if (ability && ability[1] !== 'Other Spells') c.spellcasting.ability ??= ABILITIES.find((a) => a.name === value)?.id ?? null
    const m = key.match(/^spells_(\d):\d+_:(.+):1$/)
    if (!m || !value.trim()) continue
    const spellLevel = Number(m[1])
    const tag = value.match(/\s*\((.*)\)\s*$/)
    const name = value.slice(0, tag?.index ?? value.length).trim()
    const note = tag?.[1] ?? ''
    const other = m[2] === 'Other Spells'
    const always = other || /always prepared/i.test(note)
    const matches = data.spells.filter((s) => spellKey(s.name) === spellKey(name))
    const hit = matches.find((s) => s.ruleset === '2024') ?? matches[0]
    c.spells.push({
      id: newId(), spellId: hit?.id ?? null, name, level: spellLevel,
      prepared: spellLevel === 0 || always || f[key.replace('spells_', 'prepare_')] === 'Yes',
      ...(always && spellLevel > 0 ? { alwaysPrepared: true } : {}),
      notes: note || (other ? 'other source' : ''), ...(hit ? { details: detailsFromSpell(hit) } : {})
    })
  }
  if (c.spells.some((s) => s.level > 0)) {
    const row = cls?.progression.find((r) => r.level === level)
    const pact = row?.columns['Spell Slots']
    const pactLevel = row?.columns['Slot Level']
    if (row?.spellSlots?.some(Boolean)) c.spellcasting.slotsMax = Array.from({ length: 9 }, (_, i) => row.spellSlots?.[i] ?? 0)
    else if (typeof pact === 'number' && typeof pactLevel === 'number') c.spellcasting.slotsMax[pactLevel - 1] = pact
    else check.push('Spell slots could not be worked out: set them in Edit sheet.')
  }

  // Inventory (Aurora puts equipped item names in [brackets]) and coins
  const worn = [f.details_equipped_armor, f.details_equipped_shield].filter(Boolean).map((x) => spellKey(x))
  for (const prefix of ['equipment_page_gear', 'equipment_page_magic_gear']) {
    for (let i = 0; i < 60; i++) {
      const name = f[`${prefix}_name.${i}`]
      if (!name) continue
      const quantity = Math.max(1, num(f[`${prefix}_count.${i}`], 1))
      const total = Number.parseFloat(f[`${prefix}_weight.${i}`] ?? '') || 0
      const clean = name.replace(/[[\]]/g, '').trim()
      c.inventory.push({ id: newId(), itemId: null, name: clean, quantity, weight: Math.round((total / quantity) * 100) / 100, equipped: name.startsWith('[') || worn.includes(spellKey(clean)), attuned: false, notes: '' })
    }
  }
  for (const coin of ['cp', 'sp', 'ep', 'gp', 'pp'] as const) c.coins[coin] = num(f[`equipment_page_coins_${coin}`]?.replace(/,/g, ''))

  // Where the sheet's saving throw or skill total differs from the calculated one, keep the sheet's number.
  const modifiers: Modifier[] = []
  const differ = (target: string, printed: string | undefined, calculated: number) => {
    if (printed && num(printed, calculated) !== calculated) modifiers.push({ target, op: 'add', value: num(printed) - calculated })
  }
  for (const a of ABILITIES) differ(`save.${a.id}`, f[`details_${a.id}_save_total`], saveBonus(c, a.id))
  for (const s of SKILLS) differ(`skill.${s.id}`, f[`${skillField(s.id)}_total`], skillBonus(c, s.id))
  if (modifiers.length) {
    const effect = sheetEffect('Bonuses from the imported sheet', modifiers.map((m) => `${m.target.replace('.', ' ')} ${formatBonus(Number(m.value))}`).join(', '), 'Imported sheet', 'feature')
    c.customEffects.push({ ...effect, modifiers })
  }

  c.notes.backstory = f.background_story ?? ''
  c.notes.allies = f.background_allies ?? ''
  const extra = [f.details_resistances, f.details_attack_description, f.background_additional_features, f.equipment_page_additional_treasure, f.equipment_page_quest_items].filter(Boolean)
  c.notes.general = [`Imported from a PDF sheet. Check it against play, then use "Check sheet".${check.map((x) => `\n- ${x}`).join('')}`, ...extra].join('\n\n').replace(/\r\n?/g, '\n')
  return c
}
