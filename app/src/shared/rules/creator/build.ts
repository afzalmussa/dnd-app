// Turns the creator's choices into a level 1 character. The class's level 1 goes through the same
// planLevelUp / applyLevelUp as a level up; this file adds what only a new character gets.

import type { BackgroundInfo, ItemInfo, SpeciesInfo, SpeciesOption } from '../../api'
import { createBlankCharacter } from '../../character'
import { ABILITIES, ARMOR_TRAINING, LANGUAGES, SKILLS, TOOLS } from '../../coreRules'
import type { Ability, CharacterFile } from '../../schema/character'
import { mod } from '../abilities'
import { addPerLevelHp, applyLevelUp, featEffect, planLevelUp, type ClassData, type LevelUpChoices, type Requirement, type RulesData } from '../levelUp'
import { spellKey } from '../spellData'
import { grantSpell } from '../spellPrep'
import { increaseProblems, scoreProblems, withIncreases, type ScoreMethod } from './abilityScores'
import { applyEquipment, parseEquipment, wornArmor } from './equipment'
import { APPLIED_FEATS, applyClassChoices, applyFeat, applyMartialArts, ARMOR_TOGGLE, classChoiceRequirements, featRequirements } from './grants'

export interface CreatorData extends RulesData {
  species: SpeciesInfo[]
  backgrounds: BackgroundInfo[]
  items: ItemInfo[]
}

export interface CreatorChoices {
  name: string
  player: string
  classId: string
  targetLevel: number
  backgroundId: string
  increases: Partial<Record<Ability, number>>
  backgroundTool: string
  speciesId: string
  size: string
  speciesPicks: Record<string, string> // species choice id (or spellAbility) -> option id
  languages: string[] // two, besides Common
  method: ScoreMethod
  scores: Record<Ability, number>
  rolls: number[] // the six typed totals, for method 'rolled'
  skills: string[] // skill ids
  speciesSkills: string[]
  classTools: string[]
  picks: Record<string, string[]> // requirement id -> choice
  notes: Record<string, string>
  // Option labels, with the class and background they were picked from: labels repeat between them. Set with setEquipment.
  equipment: { class: string; background: string; classId: string; backgroundId: string }
}

// count 0 is a typed note, kept in choices.notes; every other requirement is read and written with picksFor / setPicks.
export interface CreatorRequirement {
  id: string
  step: 'species' | 'skills' | 'class' | 'spells'
  prompt: string
  count: number
  options: { id: string; label: string; detail?: string }[]
}

export function emptyChoices(): CreatorChoices {
  return {
    name: '', player: '', classId: '', targetLevel: 1, backgroundId: '', increases: {}, backgroundTool: '',
    speciesId: '', size: '', speciesPicks: {}, languages: [], method: 'standard',
    scores: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 }, rolls: [],
    skills: [], speciesSkills: [], classTools: [], picks: {}, notes: {}, equipment: { class: '', background: '', classId: '', backgroundId: '' }
  }
}

// Requirements with a field of their own in CreatorChoices.
const LISTS = { 'class.skills': 'skills', 'class.tools': 'classTools', 'species.languages': 'languages', 'species.skills': 'speciesSkills' } as const
const SINGLES = { 'background.tool': 'backgroundTool', 'species.size': 'size' } as const
const speciesKey = (id: string) => (id.startsWith('species.') ? id.slice('species.'.length) : null)

export function picksFor(choices: CreatorChoices, id: string): string[] {
  if (id in LISTS) return choices[LISTS[id as keyof typeof LISTS]]
  const key = speciesKey(id)
  const one = id in SINGLES ? choices[SINGLES[id as keyof typeof SINGLES]] : key !== null ? choices.speciesPicks[key] : null
  if (one !== null) return one ? [one] : []
  return choices.picks[id] ?? []
}

export function setPicks(choices: CreatorChoices, id: string, values: string[]): CreatorChoices {
  if (id in LISTS) return { ...choices, [LISTS[id as keyof typeof LISTS]]: values }
  if (id in SINGLES) return { ...choices, [SINGLES[id as keyof typeof SINGLES]]: values[0] ?? '' }
  const key = speciesKey(id)
  if (key !== null) return { ...choices, speciesPicks: { ...choices.speciesPicks, [key]: values[0] ?? '' } }
  return { ...choices, picks: { ...choices.picks, [id]: values } }
}

export function setEquipment(choices: CreatorChoices, side: 'class' | 'background', label: string): CreatorChoices {
  return { ...choices, equipment: { ...choices.equipment, [side]: label, [`${side}Id`]: choices[`${side}Id`] } }
}

// The first ten languages in coreRules.json are the PHB's Standard Languages.
const STANDARD_LANGUAGES = LANGUAGES.slice(1, LANGUAGES.indexOf('Orc') + 1)
const ARTISAN_TOOLS = TOOLS.slice(0, TOOLS.indexOf("Woodcarver's Tools") + 1)
const ANY_TOOL = /\(any\)|\(one of your choice\)|of your choice\b/i // equipment rows the player names

const straight = (text: string) => text.replace(/’/g, "'").trim()
const named = (id: string) => ({ id, label: id })
const unique = (list: string[]) => [...new Set(list)]
const skillByName = (name: string) => SKILLS.find((s) => spellKey(s.name) === spellKey(name))
const skillName = (id: string) => SKILLS.find((s) => s.id === id)?.name ?? id
const abilityName = (id: string) => ABILITIES.find((a) => a.id === id)?.name ?? id

function toolPool(text: string): string[] {
  const pool = [
    ...(/artisan/i.test(text) ? ARTISAN_TOOLS : []),
    ...(/instrument/i.test(text) ? TOOLS.filter((t) => t.startsWith('Musical Instrument')) : []),
    ...(/gaming set/i.test(text) ? TOOLS.filter((t) => t.startsWith('Gaming Set')) : [])
  ]
  return pool.length || !/\btools?\b/i.test(text) ? pool : TOOLS
}

// Printed tool proficiencies: fixed names, and "Choose 3 Musical Instruments" style sentences.
function readTools(printed: (string | null | undefined)[]): { fixed: string[]; count: number; pool: string[] } {
  const out = { fixed: [] as string[], count: 0, pool: [] as string[] }
  for (const part of printed.flatMap((p) => (p ? straight(p).split(/,\s*/) : []))) {
    const known = TOOLS.find((t) => t.toLowerCase() === part.toLowerCase())
    const pool = known ? [] : toolPool(part)
    if (pool.length && /choose|\bone\b|of your choice/i.test(part)) {
      const count = part.match(/choose (\d+|two|three)\b/i)?.[1].toLowerCase()
      out.count += count === 'two' ? 2 : count === 'three' ? 3 : Number(count ?? 1)
      out.pool = unique([...out.pool, ...pool])
    } else out.fixed.push(known ?? part)
  }
  return out
}

// A legacy background's languages: plain names are known; anything else ("one other language of your choice") is a choice.
function backgroundLanguages(background: BackgroundInfo | undefined): { fixed: string[]; choice: boolean } {
  const parts = background?.languages ? straight(background.languages).split(/,\s*|\s+and\s+/) : []
  const fixed = parts.filter((part) => LANGUAGES.includes(part))
  return { fixed, choice: fixed.length < parts.length }
}

function selected(choices: CreatorChoices, data: CreatorData) {
  const cls = data.classes.find((c) => c.id === choices.classId)
  const background = data.backgrounds.find((b) => b.id === choices.backgroundId)
  const species = data.species.find((s) => s.id === choices.speciesId)
  const options: SpeciesOption[] = species?.choices.flatMap((ch) => ch.options.filter((o) => o.id === choices.speciesPicks[ch.id])) ?? []
  const classTools = readTools(cls?.toolProficiencies ?? [])
  const backgroundTools = readTools([background?.toolProficiency])
  return {
    cls, background, species, options, classTools, backgroundTools,
    doubledTools: classTools.fixed.filter((t) => backgroundTools.fixed.includes(t)),
    features: cls?.features.filter((f) => f.level === 1) ?? []
  }
}

function equipmentOption(choices: CreatorChoices, data: CreatorData, side: 'class' | 'background') {
  const s = selected(choices, data)
  const options = parseEquipment((side === 'class' ? s.cls?.startingEquipment : s.background?.equipment) ?? '', data.items)
  const current = choices.equipment[`${side}Id`] === choices[`${side}Id`]
  return { options, chosen: current ? options.find((o) => o.label === choices.equipment[side]) : undefined }
}

function grantNoted(c: CharacterFile, name: string, source: string, data: CreatorData, notes: string[]): void {
  if (!grantSpell(c, name, source, data.spells)) notes.push(`${name} (${source}) is not in the spell data: it was added by name only.`)
}

const hasTrait = (species: SpeciesInfo | undefined, name: string) => !!species?.traits.some((t) => t.level <= 1 && t.name === name)

const picksUnder = (choices: CreatorChoices, prefix: string): Record<string, string[]> =>
  Object.fromEntries(Object.entries(choices.picks).flatMap(([id, v]) => (id.startsWith(prefix) ? [[id.slice(prefix.length), v]] : [])))

// The feats the character starts with, from the background and from Versatile, with any spell list already fixed.
function startingFeats(choices: CreatorChoices, data: CreatorData) {
  const s = selected(choices, data)
  const sources = [
    { key: 'background', id: s.background && (s.background.originFeatId ?? choices.picks['background.feat']?.[0]), fixed: s.background?.originFeatChoice ?? null },
    { key: 'species', id: hasTrait(s.species, 'Versatile') ? choices.speciesPicks.feat : undefined, fixed: null }
  ]
  return sources.flatMap(({ key, id, fixed }) => (id ? [{ key, id, fixed, name: data.feats.find((f) => f.id === id)?.name ?? id }] : []))
}

// Everything the class's level 1 depends on: scores, proficiencies, spells already granted, and the choices
// of feats and class orders. Each of those is asked for without the spells granted before it.
function draft(choices: CreatorChoices, data: CreatorData): { c: CharacterFile; notes: string[]; requirements: CreatorRequirement[] } {
  const s = selected(choices, data)
  const notes: string[] = []
  const c = createBlankCharacter()
  c.manualValues.classes = []
  c.name = choices.name.trim()
  c.player = choices.player.trim()
  c.abilityScores = withIncreases(choices.scores, choices.increases)
  const p = c.proficiencies
  p.savingThrows = [...(s.cls?.savingThrows ?? [])]
  p.weapons = [...(s.cls?.weaponProficiencies ?? [])].filter((w) => w !== 'None')
  const training = (s.cls?.armorTraining ?? []).join(' ')
  p.armor = ARMOR_TRAINING.filter((a) => new RegExp(a.split(' ')[0].replace(/s$/, ''), 'i').test(training))
  const backgroundSkills = (s.background?.skillProficiencies ?? []).flatMap((name) => {
    const skill = skillByName(name)
    if (!skill) notes.push(`Background skill "${name}" was not recognised: add it by hand.`)
    return skill ? [skill.id] : []
  })
  for (const id of [...backgroundSkills, ...choices.skills, ...choices.speciesSkills]) {
    if (SKILLS.some((k) => k.id === id)) p.skills[id] = 'proficient'
  }
  p.tools = unique([
    ...s.backgroundTools.fixed, ...s.classTools.fixed, choices.backgroundTool, ...choices.classTools, ...(choices.picks['class.toolReplacement'] ?? [])
  ].filter(Boolean))
  const featureLanguages = s.features.flatMap((f) => LANGUAGES.filter((l) => l === straight(f.name)))
  p.languages = unique(['Common', ...backgroundLanguages(s.background).fixed, ...choices.languages, ...featureLanguages, ...(choices.picks['class.language'] ?? [])])

  if (s.species) {
    for (const x of [...s.species.spells, ...s.options.flatMap((o) => o.spells ?? [])]) {
      if (x.level <= 1) grantNoted(c, x.name, s.species.name, data, notes)
    }
  }
  for (const f of s.features) {
    const name = f.text.match(/always have the ([^.]+?) spell prepared/i)?.[1]
    if (name) grantNoted(c, name, s.cls!.name, data, notes)
  }

  const requirements: CreatorRequirement[] = []
  // Adds the requirements under their prefix and returns the picks that are still allowed.
  const offer = (prefix: string, list: CreatorRequirement[]) => {
    const known = new Set(c.spells.map((x) => spellKey(x.name)))
    return Object.fromEntries(list.map((r) => {
      const options = r.step === 'spells' ? r.options.filter((o) => !known.has(spellKey(o.label))) : r.options
      requirements.push({ ...r, id: prefix + r.id, options })
      return [r.id, (choices.picks[prefix + r.id] ?? []).filter((v) => options.some((o) => o.id === v))]
    }))
  }
  const manual = (what: string, name: string) => {
    if (!APPLIED_FEATS.includes(name)) notes.push(`${what} ${name}: recorded as a feature. Apply its benefits by hand.`)
  }
  const lists: string[] = [] // Magic Initiate may be taken twice, with different lists
  for (const feat of startingFeats(choices, data)) {
    const prefix = `feat.${feat.key}.`
    const raw = picksUnder(choices, prefix)
    const list = feat.fixed ?? raw.list?.find((l) => !lists.includes(l))
    const asked = featRequirements(feat.name, feat.fixed, data, { ...raw, list: list ? [list] : [] })
    const picks = offer(prefix, asked.map((r) => (r.id === 'list' ? { ...r, options: r.options.filter((o) => !lists.includes(o.id)) } : r)))
    applyFeat(c, feat.name, { ...picks, list: list && feat.name === 'Magic Initiate' ? [list] : [] }, data)
    if (list) lists.push(list)
    manual('Origin feat', feat.name)
  }
  if (hasTrait(s.species, 'Dwarven Toughness')) addPerLevelHp(c, 'Dwarven Toughness')
  if (s.cls) {
    const { spellbook: _later, ...picks } = offer('class.', classChoiceRequirements(s.cls, data, picksUnder(choices, 'class.')))
    applyClassChoices(c, s.cls, picks, data)
    const style = data.feats.find((f) => f.id === picks.style?.[0])
    if (style) manual('Fighting Style', style.name)
    const role = picks.order?.[0]
    if (role === 'Thaumaturge' || role === 'Magician') notes.push(`${role}: the bonus to Intelligence checks is not added to your skills. See the Order feature.`)
  }
  return { c, notes, requirements }
}

function fromPlan(req: Requirement): CreatorRequirement {
  const base = { id: req.id, prompt: req.prompt, step: 'class' as const }
  switch (req.kind) {
    case 'subclass': return { ...base, count: 1, options: req.options.map((o) => ({ id: o.id, label: o.name })) }
    case 'asiOrFeat': return { ...base, count: 1, options: req.feats.map((f) => ({ id: f.id, label: f.name, detail: f.text })) }
    case 'spells': return { ...base, step: 'spells', count: req.count, options: req.options.map((o) => ({ id: o.id, label: o.name, detail: o.text })) }
    case 'expertise': return { ...base, count: req.count, options: req.options.map((o) => ({ id: o.id, label: o.name })) }
    case 'weaponMastery': return { ...base, count: req.count, options: req.options.map(named) }
    case 'note': return { ...base, count: 0, options: [] }
  }
}

const hasLevelOne = (cls: ClassData) => cls.progression.some((r) => r.level === 1)

export function creatorRequirements(choices: CreatorChoices, data: CreatorData): CreatorRequirement[] {
  const s = selected(choices, data)
  const out: CreatorRequirement[] = []
  const ask = (id: string, step: CreatorRequirement['step'], prompt: string, count: number, options: CreatorRequirement['options']) =>
    out.push({ id, step, prompt, count, options })

  if (s.species) {
    if (s.species.sizeOptions.length > 1) ask('species.size', 'species', 'Choose your size', 1, s.species.sizeOptions.map(named))
    for (const ch of s.species.choices) ask(`species.${ch.id}`, 'species', ch.prompt, 1, ch.options.map((o) => ({ id: o.id, label: o.name, detail: o.text })))
    const skillTrait = s.species.traits.find((t) => t.level <= 1 && (t.name === 'Skillful' || t.name === 'Keen Senses'))
    if (skillTrait) {
      const listed = SKILLS.filter((k) => new RegExp(`\\b${k.name}\\b`).test(skillTrait.text))
      ask('species.skills', 'species', `${skillTrait.name}: choose a skill`, 1, (listed.length ? listed : SKILLS).map((k) => ({ id: k.id, label: k.name })))
    }
    if (hasTrait(s.species, 'Versatile')) {
      const had = startingFeats(choices, data).find((f) => f.key === 'background')?.id
      const feats = data.feats.filter((f) => f.category === 'Origin' && (f.id !== had || /\brepeatable\b/i.test(f.text)))
      ask('species.feat', 'species', 'Versatile: choose an Origin feat', 1, feats.map((f) => ({ id: f.id, label: f.name, detail: f.text })))
    }
    if (s.species.spellAbilityOptions.length > 1) {
      ask('species.spellAbility', 'species', `Spellcasting ability for your ${s.species.name} spells`, 1, s.species.spellAbilityOptions.map((a) => ({ id: a, label: abilityName(a) })))
    }
  }
  ask('species.languages', 'species', 'Choose two languages besides Common', 2, STANDARD_LANGUAGES.map(named))

  if (s.background) {
    if (!s.background.originFeatId) {
      ask('background.feat', 'skills', 'Choose an Origin feat', 1, data.feats.filter((f) => f.category === 'Origin').map((f) => ({ id: f.id, label: f.name, detail: f.text })))
    }
    if (s.backgroundTools.count) ask('background.tool', 'skills', `Background tool: choose ${s.backgroundTools.count}`, 1, s.backgroundTools.pool.map(named))
  }

  if (s.cls) {
    const skills = s.cls.skillChoices
    if (skills?.count) {
      const from = skills.from.includes('any') ? SKILLS : skills.from.flatMap((n) => skillByName(n) ?? [])
      ask('class.skills', 'skills', `Choose ${skills.count} ${s.cls.name} skills`, skills.count, from.map((k) => ({ id: k.id, label: k.name })))
    }
    if (s.classTools.count) ask('class.tools', 'skills', `Choose ${s.classTools.count} ${s.cls.name} tool proficiencies`, s.classTools.count, s.classTools.pool.map(named))
    if (s.doubledTools.length) {
      const have = [...s.classTools.fixed, ...s.backgroundTools.fixed]
      ask('class.toolReplacement', 'skills', `${s.doubledTools.join(', ')} is granted twice: choose another tool`, s.doubledTools.length, TOOLS.filter((t) => !have.includes(t)).map(named))
    }
    if (s.features.some((f) => /one other language of your choice/i.test(f.text))) {
      const given = s.features.map((f) => straight(f.name))
      ask('class.language', 'skills', `Choose one more ${s.cls.name} language`, 1, LANGUAGES.filter((l) => l !== 'Common' && !given.includes(l)).map(named))
    }
  }

  for (const side of ['class', 'background'] as const) {
    const row = equipmentOption(choices, data, side).chosen?.items.find((i) => ANY_TOOL.test(i.name) && toolPool(i.name).length)
    if (row) ask(`${side}.equipmentTool`, side === 'class' ? 'class' : 'skills', `Equipment: choose your ${row.name.replace(ANY_TOOL, '').trim()}`, 1, toolPool(row.name).map(named))
  }

  const start = draft(choices, data)
  out.push(...start.requirements)
  if (s.cls && hasLevelOne(s.cls)) {
    const asked = new Set(start.requirements.map((r) => r.id))
    // These features have real choices above, so planLevelUp's written note for them is dropped.
    const replaced = s.features.filter((f) => (f.name === 'Fighting Style' && asked.has('class.style')) || (/ Order$/.test(f.name) && asked.has('class.order')) ||
      (f.name === "Thieves' Cant" && out.some((r) => r.id === 'class.language')))
      .map((f) => `${s.cls!.id}.1.choice.${f.id}`)
    const book = asked.has('class.spellbook') ? new Set(choices.picks['class.spellbook']) : null
    for (const r of planLevelUp(start.c, s.cls, data).requirements.filter((x) => !replaced.includes(x.id)).map(fromPlan)) {
      // A spellbook caster prepares from the book.
      out.push(book && r.id === `${s.cls.id}.1.prepared` ? { ...r, options: r.options.filter((o) => book.has(o.id)) } : r)
    }
  }
  return out
}

// Drops whatever no longer applies after an earlier choice changed.
export function pruneChoices(choices: CreatorChoices, data: CreatorData): CreatorChoices {
  let p = structuredClone(choices)
  const found = selected(p, data)
  if (!found.cls) p.classId = ''
  if (!found.species) p.speciesId = ''
  if (!found.background) p.backgroundId = ''
  const allowed = found.background?.abilityOptions
  p.increases = Object.fromEntries(Object.entries(p.increases).filter(([a, n]) => n && allowed && (!allowed.length || allowed.includes(a as Ability))))

  // Repeated: expertise and spell lists depend on picks an earlier pass may drop (a feat, then its spells, then the class's).
  for (let pass = 0; pass < 3; pass++) {
    const reqs = new Map(creatorRequirements(p, data).map((r) => [r.id, r]))
    const stored = [...Object.keys(LISTS), ...Object.keys(SINGLES), ...Object.keys(p.speciesPicks).map((k) => `species.${k}`), ...Object.keys(p.picks)]
    for (const id of stored) {
      const options = new Set(reqs.get(id)?.options.map((o) => o.id))
      p = setPicks(p, id, picksFor(p, id).filter((v) => options.has(v)))
    }
    for (const key of Object.keys(p.speciesPicks)) if (!reqs.has(`species.${key}`)) delete p.speciesPicks[key]
    for (const id of Object.keys(p.picks)) if (!reqs.has(id)) delete p.picks[id]
    p.notes = Object.fromEntries(Object.entries(p.notes).filter(([id]) => reqs.get(id)?.count === 0))
  }
  for (const side of ['class', 'background'] as const) if (!equipmentOption(p, data, side).chosen) p = { ...p, equipment: { ...p.equipment, [side]: '', [`${side}Id`]: '' } }
  return p
}

// What still stops the character being created. Empty means ready.
export function creationProblems(choices: CreatorChoices, data: CreatorData): string[] {
  if (!data.species.length || !data.backgrounds.length || !data.classes.length) {
    return ['Class, species or background data is missing. Run the book import for the Player\'s Handbook, or use a blank sheet.']
  }
  const p = pruneChoices(choices, data)
  const s = selected(p, data)
  const problems: string[] = []
  if (!p.name.trim()) problems.push('Give the character a name.')
  if (!(Number.isInteger(p.targetLevel) && p.targetLevel >= 1 && p.targetLevel <= 20)) problems.push('The starting level must be from 1 to 20.')
  if (!s.cls) problems.push('Choose a class.')
  else if (!hasLevelOne(s.cls)) problems.push(`${s.cls.name} has no level 1 in the imported data.`)
  if (!s.background) problems.push('Choose a background.')
  else problems.push(...increaseProblems(p.increases, s.background.abilityOptions))
  if (!s.species) problems.push('Choose a species.')
  problems.push(...scoreProblems(p.method, p.scores, p.rolls))

  for (const r of creatorRequirements(p, data)) {
    const have = unique(picksFor(p, r.id)).length
    if (r.count && have !== r.count) problems.push(`${r.prompt} (${have}/${r.count})`)
  }

  const twice = (kind: string, sources: [string, string[]][], name: (id: string) => string) => {
    const seen = new Map<string, string>()
    for (const [source, ids] of sources) {
      for (const id of ids) {
        const first = seen.get(id)
        if (first) problems.push(`${name(id)} is already granted by ${first}. Choose another ${kind}.`)
        else seen.set(id, source)
      }
    }
  }
  const featPicks = startingFeats(p, data).map((f) => ({
    source: `your ${f.name} feat`, ids: [...(p.picks[`feat.${f.key}.skills`] ?? []), ...(p.picks[`feat.${f.key}.tools`] ?? [])]
  }))
  const isSkill = (id: string) => SKILLS.some((k) => k.id === id)
  twice('skill', [
    ['your background', (s.background?.skillProficiencies ?? []).flatMap((n) => skillByName(n)?.id ?? [])],
    ['your class skills', p.skills], ['your species', p.speciesSkills],
    ...featPicks.map((f): [string, string[]] => [f.source, f.ids.filter(isSkill)])
  ], skillName)
  twice('tool', [
    ['your background', [...s.backgroundTools.fixed, p.backgroundTool].filter(Boolean)],
    ['your class', [...s.classTools.fixed.filter((t) => !s.doubledTools.includes(t)), ...p.classTools, ...(p.picks['class.toolReplacement'] ?? [])]],
    ...featPicks.map((f): [string, string[]] => [f.source, f.ids.filter((id) => !isSkill(id))])
  ], (t) => t)
  twice('language', [['your background', backgroundLanguages(s.background).fixed], ['your species step', p.languages], ['your class', p.picks['class.language'] ?? []]], (l) => l)

  for (const side of ['class', 'background'] as const) {
    const { options, chosen } = equipmentOption(p, data, side)
    if (options.length && !chosen) problems.push(`Choose your ${side} equipment.`)
  }
  return problems
}

export function createCharacter(choices: CreatorChoices, data: CreatorData): { character: CharacterFile; notes: string[] } {
  const problems = creationProblems(choices, data)
  if (problems.length) throw new Error(problems.join(' '))
  const p = pruneChoices(choices, data)
  const s = selected(p, data)
  const cls = s.cls!
  const species = s.species!
  const background = s.background!
  const start = draft(p, data)
  const notes = start.notes

  const plan = planLevelUp(start.c, cls, data)
  const levelChoices: LevelUpChoices = { hp: { method: 'manual', value: plan.hitDie }, picks: {}, asi: {}, notes: p.notes }
  for (const r of plan.requirements) {
    if (r.kind === 'asiOrFeat') levelChoices.asi[r.id] = { mode: 'feat', abilities: [], feat: p.picks[r.id][0] }
    else if (r.kind !== 'note') levelChoices.picks[r.id] = p.picks[r.id]
  }
  const c = applyLevelUp(start.c, plan, levelChoices, cls).character
  // Level 1 is not a level up: the full hit die, and nothing to undo.
  const extraHp = (c.creator?.perLevelHp ?? []).reduce((sum, x) => sum + x.hp, 0)
  c.manualValues.maxHp = Math.max(1, plan.hitDie + mod(c, 'con')) + extraHp
  c.state.hpCurrent = c.manualValues.maxHp
  c.levels[0].hp = { method: 'max', value: plan.hitDie }
  delete c.levelUndo

  const size = p.size || species.sizeOptions[0]
  c.creator = { ...c.creator, speciesChoices: { ...p.speciesPicks, size } }
  applyClassChoices(c, cls, { spellbook: p.picks['class.spellbook'] ?? [] }, data)
  c.speciesId = species.id
  c.speciesName = species.name
  c.backgroundId = background.id
  c.backgroundName = background.name
  c.manualValues.speed = s.options.find((o) => o.speedFeet)?.speedFeet ?? species.speedFeet
  const darkvision = s.options.find((o) => o.darkvisionFeet)?.darkvisionFeet ?? species.darkvisionFeet
  if (darkvision) c.senses = [`Darkvision ${darkvision} ft`]
  c.defenses.resistances = unique([...species.resistances, ...s.options.flatMap((o) => o.resistance ?? [])])

  // The sheet holds one spellcasting ability: the class's, or the species one for a character with no other.
  const speciesAbility = (p.speciesPicks.spellAbility as Ability) || species.spellAbilityOptions[0]
  const pact = cls.progression.some((r) => r.level === 1 && 'Cantrips' in r.columns) ? cls.primaryAbilities?.[0] : undefined // Pact Magic has no ability field
  const classAbility = cls.spellcasting?.ability ?? pact
  const feats = startingFeats(p, data)
  const featAbilities = feats.flatMap((f) => (p.picks[`feat.${f.key}.ability`]?.[0] as Ability | undefined) ?? [])
  c.spellcasting.ability = classAbility ?? (c.spells.length ? speciesAbility ?? featAbilities[0] ?? null : null)
  if (species.spellAbilityOptions.length && c.spellcasting.ability && speciesAbility !== c.spellcasting.ability) {
    notes.push(`${species.name} spells use ${abilityName(speciesAbility)}; the sheet's spellcasting ability is ${abilityName(c.spellcasting.ability)}.`)
  }
  for (const other of unique(featAbilities).filter((a) => a !== c.spellcasting.ability)) {
    notes.push(`Magic Initiate spells use ${abilityName(other)}; the sheet's spellcasting ability is ${abilityName(c.spellcasting.ability ?? '')}.`)
  }
  if (classAbility && !c.spellcasting.slotsMax.some((n) => n > 0)) notes.push(`The book data has no level 1 spell slots for ${cls.name}: set them on the Spells tab.`)

  const traitSource = `${species.name} (${species.legacy ? 'legacy' : '2024'})`
  const abilityLine = species.spellAbilityOptions.length > 1 ? `\n\nSpellcasting ability: ${abilityName(speciesAbility)}.` : ''
  const trait = (name: string, text: string) => c.customEffects.push(featEffect(name, traitSource, text, 'trait'))
  const picked = (name: string) => species.choices
    .filter((ch) => ch.prompt === name)
    .flatMap((ch) => ch.options.filter((o) => o.id === p.speciesPicks[ch.id]))
    .map((o) => `\n\nChosen: ${o.name}. ${o.text}${abilityLine}`).join('')
  trait(species.name, `${species.creatureType}. Size: ${size}.${abilityLine}`)
  const level1 = species.traits.filter((t) => t.level <= 1)
  for (const t of level1) trait(t.name, t.text + picked(t.name))
  for (const ch of species.choices) if (!level1.some((t) => t.name === ch.prompt)) trait(ch.prompt, picked(ch.prompt).trim())

  c.origin.backgroundIncreases = { ...p.increases }
  const origin = feats.find((f) => f.key === 'background')!
  const list = origin.fixed ?? p.picks['feat.background.list']?.[0]
  c.origin.originFeat = `${origin.name}${list ? ` (${list})` : ''}`
  if (background.grantedFeat) {
    const granted = data.feats.find((f) => spellKey(f.name) === spellKey(background.grantedFeat!))
    c.customEffects.push(featEffect(background.grantedFeat, `${background.name} (legacy)`, granted?.text ?? `Granted by the ${background.name} background. See its book for the rules.`))
    notes.push(`${background.grantedFeat} (from ${background.name}): recorded as a feature. Apply its benefits by hand.`)
  }
  if (backgroundLanguages(background).choice) {
    c.customEffects.push(featEffect(`Languages (${background.name})`, `${background.name} (legacy)`, background.languages!))
    notes.push(`${background.name} languages (${background.languages}): the language you choose is recorded as a feature. Add it to your languages by hand.`)
  }

  // After the level 1 features, so that Unarmored Defense counts towards Armor Class.
  for (const side of ['class', 'background'] as const) {
    const { chosen } = equipmentOption(p, data, side)
    const tool = p.picks[`${side}.equipmentTool`]?.[0] ?? (side === 'class' ? p.classTools[0] : p.backgroundTool)
    if (chosen) applyEquipment(c, chosen, tool || undefined, data.items)
  }
  applyMartialArts(c, data.items)
  if (c.customEffects.some((e) => e.modifiers.some((m) => m.when === ARMOR_TOGGLE))) {
    c.state.toggles[ARMOR_TOGGLE] = wornArmor(c, data.items).some((a) => !a.bonus)
    if (!c.state.toggles[ARMOR_TOGGLE]) notes.push(`Defense: switch on "${ARMOR_TOGGLE}" on the sheet when you put armor on.`)
  }
  return { character: c, notes }
}
