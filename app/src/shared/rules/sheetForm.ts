// The printable sheet in the usual D&D layout: the character's values laid over a blank template
// (made once by tools/sheet_template from an Aurora Builder sheet), then pages for the full text of
// features, the spell list and anything that did not fit.

import { ABILITIES, SKILLS } from '../coreRules'
import type { CharacterFile, CustomEffect, SpellEntry } from '../schema/character'
import { formatBonus, initiativeBonus, mod, passivePerception, proficiencyBonus, saveBonus, skillBonus } from './abilities'
import { attackBonus, damageExpression } from './attacks'
import { carryingCapacity, dragLiftPushCapacity } from './carrying'
import { effectiveAbilityScore, effectiveDefenses, effectiveSenses } from './effects'
import { esc } from './sheetHtml'
import { spellAttackBonus, spellSaveDC } from './spellcasting'
import { armorClass, hitDicePools, maxHp, totalLevel, walkSpeed } from './summary'

export interface TemplateField {
  name: string
  rect: number[] // x0, y0, x1, y1 in points
  size: number
  align: string
  multiline: boolean
  check: boolean
}

export interface SheetTemplate {
  pages: { width: number; height: number; svg: string; fields: TemplateField[] }[]
}

const GEAR_ROWS = 40
const ATTUNED_ROWS = 20
const ATTACK_ROWS = 4
const FULL_TEXT_LIMIT = 3000 // characters that fit a box on page 1; longer lists show first sentences

const isTrait = (c: CharacterFile, e: CustomEffect) => e.kind === 'trait' || /species/i.test(e.source) || (!!c.speciesName && e.source.includes(c.speciesName))
const isBackground = (c: CharacterFile, e: CustomEffect) => /background/i.test(e.source) || (!!c.backgroundName && e.source.includes(c.backgroundName))

const firstSentence = (text: string) => {
  const flat = text.replace(/\s+/g, ' ').trim()
  const first = flat.match(/^.{20,}?[.!?](?=\s|$)/)?.[0] ?? flat
  return first.length > 260 ? `${first.slice(0, 260).replace(/\s+\S*$/, '')}…` : first
}

function buildLine(c: CharacterFile): string {
  const classes = c.manualValues.classes.filter((x) => x.name.trim())
  const text = classes.length === 1
    ? `${classes[0].name}${classes[0].subclass ? `, ${classes[0].subclass}` : ''}`
    : classes.map((x) => `${x.name} ${x.level}${x.subclass ? ` (${x.subclass})` : ''}`).join(' / ')
  return [`Level ${totalLevel(c)}`, c.speciesName, text].filter(Boolean).join(' ')
}

const gear = (c: CharacterFile) => ({ carried: c.inventory.filter((i) => !i.attuned), attuned: c.inventory.filter((i) => i.attuned) })

// Values for the template's named form fields. true ticks a circle.
export function formValues(c: CharacterFile): Record<string, string | boolean> {
  const v: Record<string, string | boolean> = {}
  const worn = c.inventory.filter((i) => i.equipped).map((i) => i.name)
  const speed = walkSpeed(c)
  const hpMax = maxHp(c)
  Object.assign(v, {
    details_character_name: c.name, background_character_name: c.name,
    details_build: buildLine(c), details_background: c.backgroundName, details_player: c.player,
    details_equipped_shield: worn.filter((n) => /shield/i.test(n)).join(', '),
    details_equipped_armor: worn.filter((n) => !/shield/i.test(n) && /armou?r|mail\b|leather|plate|splint|hide\b|padded/i.test(n)).join(', '),
    details_armor_class: String(armorClass(c)),
    details_proficiency_bonus: formatBonus(proficiencyBonus(c)),
    details_passive_perception_total: String(passivePerception(c)),
    details_initiative: formatBonus(initiativeBonus(c)),
    details_hp_max: String(hpMax),
    details_hp_current: c.state.hpCurrent === hpMax ? '' : String(c.state.hpCurrent),
    details_hp_temp: c.state.tempHp ? String(c.state.tempHp) : '',
    details_hd: hitDicePools(c).map((p) => `${p.total}d${p.die}`).join(' + '),
    details_speed_walking: speed === null ? '' : `${speed}ft.`,
    details_vision: effectiveSenses(c).join(', '),
    details_resistances: effectiveDefenses(c).resistances.length ? `Resistances: ${effectiveDefenses(c).resistances.join(', ')}` : '',
    details_inspiration: c.state.inspiration ? 'Yes' : '',
    details_exhaustion: c.state.exhaustion ? String(c.state.exhaustion) : ''
  })
  for (let n = 1; n <= 3; n++) {
    v[`details_death_save_success_${n}`] = c.state.deathSaves.successes >= n
    v[`details_death_save_fail_${n}`] = c.state.deathSaves.failures >= n
  }
  for (const a of ABILITIES) {
    v[`details_${a.id}_score`] = String(effectiveAbilityScore(c, a.id))
    v[`details_${a.id}_modifier`] = formatBonus(mod(c, a.id))
    v[`details_${a.id}_save_total`] = formatBonus(saveBonus(c, a.id))
    v[`details_${a.id}_save_proficiency`] = c.proficiencies.savingThrows.includes(a.id)
  }
  for (const s of SKILLS) {
    const key = `details_${s.id.replace(/[^a-z]/gi, '').toLowerCase()}`
    const level = c.proficiencies.skills[s.id]
    v[`${key}_total`] = formatBonus(skillBonus(c, s.id))
    v[`${key}_proficiency`] = level === 'proficient' || level === 'expertise'
    v[`${key}_expertise`] = level === 'expertise'
  }
  c.attacks.slice(0, ATTACK_ROWS).forEach((a, i) => {
    const key = `details_attack${i + 1}`
    v[`${key}_weapon`] = a.name
    v[`${key}_range`] = a.range
    v[`${key}_attack`] = `${formatBonus(attackBonus(c, a))} vs AC`
    v[`${key}_damage`] = `${damageExpression(c, a)} ${a.damageType}`
    v[`${key}_description`] = [a.mastery, a.notes].filter(Boolean).join(' · ')
  })
  v.details_attack_description = c.attacks.slice(ATTACK_ROWS).map((a) => `${a.name}: ${formatBonus(attackBonus(c, a))}, ${damageExpression(c, a)} ${a.damageType}`).join('\n')

  v.background_allies = c.notes.allies ?? ''
  v.background_story = c.notes.backstory ?? ''
  v.background_additional_features = c.notes.general ?? ''
  v.background_feature_name = c.customEffects.find((e) => isBackground(c, e))?.name ?? ''

  const { carried, attuned } = gear(c)
  const rows = (prefix: string, items: CharacterFile['inventory'], max: number) => items.slice(0, max).forEach((item, i) => {
    v[`${prefix}_name.${i}`] = item.name
    v[`${prefix}_count.${i}`] = String(item.quantity)
    v[`${prefix}_weight.${i}`] = item.weight ? String(Math.round(item.weight * item.quantity * 10) / 10) : ''
  })
  rows('equipment_page_gear', carried, GEAR_ROWS)
  rows('equipment_page_magic_gear', attuned, ATTUNED_ROWS)
  v.equipment_page_attunement_current = String(attuned.length)
  v.equipment_page_attunement_max = '3'
  for (const [coin, n] of Object.entries(c.coins)) v[`equipment_page_coins_${coin}`] = n ? String(n) : ''
  const strength = effectiveAbilityScore(c, 'str')
  v.equipment_page_weight_carried = String(Math.round(c.inventory.reduce((sum, i) => sum + i.weight * i.quantity, 0) * 10) / 10)
  v.equipment_page_weight_capacity = String(carryingCapacity(strength))
  v.equipment_page_weight_drag = String(dragLiftPushCapacity(strength))
  return v
}

// Text for the boxes on the template that are plain page, not form fields. [page index, rect, html]
function boxes(c: CharacterFile): [number, number[], string][] {
  const list = (effects: CustomEffect[]) => {
    const full = effects.reduce((n, e) => n + e.description.length, 0) <= FULL_TEXT_LIMIT
    return effects.map((e) => `<p><b><i>${esc(e.name)}.</i></b> ${esc(full ? e.description : firstSentence(e.description))}</p>`).join('')
  }
  const traits = c.customEffects.filter((e) => isTrait(c, e) && !isBackground(c, e))
  const features = c.customEffects.filter((e) => !isTrait(c, e) && !isBackground(c, e))
  const background = c.customEffects.filter((e) => isBackground(c, e))
  const p = c.proficiencies
  const proficiencies = ([['Armor Proficiencies', p.armor], ['Weapon Proficiencies', p.weapons], ['Tool Proficiencies', p.tools], ['Languages', p.languages]] as const)
    .map(([label, values]) => `<p><b><i>${label}.</i></b> ${esc(values.join(', ') || '–')}</p>`).join('')
  const itemNotes = c.inventory.filter((i) => i.notes.trim()).map((i) => `<p><b><i>${esc(i.name)}.</i></b> ${esc(i.notes)}</p>`).join('')
  return [
    [0, [221, 413, 391, 578], list(traits)],
    [0, [410, 131, 577, 629], list(features)],
    [0, [410, 659, 577, 750], proficiencies],
    [1, [38, 613, 196, 688], list(background)],
    [2, [413, 36, 578, 590], itemNotes]
  ]
}

function place(rect: number[]): string {
  const [x0, y0, x1, y1] = rect.map(Number)
  return `left:${x0}pt;top:${y0}pt;width:${x1 - x0}pt;height:${y1 - y0}pt`
}

function fieldHtml(f: TemplateField, value: string | boolean | undefined): string {
  if (!value) return ''
  if (value === true) return f.check ? `<div class="tick" style="${place(f.rect)}"></div>` : ''
  const align = ['center', 'right'].includes(f.align) ? f.align : 'left'
  const size = Number(f.size) || 8
  return `<div class="fit ${f.multiline ? 'multi' : 'single'}" data-size="${size}" style="${place(f.rect)};font-size:${size}pt;text-align:${align}">${f.multiline ? esc(value) : `<span>${esc(value)}</span>`}</div>`
}

const LEVEL_NAMES = ['Cantrips', '1st level', '2nd level', '3rd level', '4th level', '5th level', '6th level', '7th level', '8th level', '9th level']

function spellPages(c: CharacterFile): string {
  if (!c.spells.length) return ''
  const ability = ABILITIES.find((a) => a.id === c.spellcasting.ability)?.name ?? ''
  const attack = spellAttackBonus(c)
  const isReady = (s: SpellEntry) => s.level === 0 || s.prepared || !!s.alwaysPrepared
  const head = [
    [ability, 'Spellcasting ability'], [attack === null ? '' : formatBonus(attack), 'Spell attack bonus'],
    [spellSaveDC(c) ?? '', 'Saving throw DC'], [c.spells.filter((s) => s.level > 0 && s.prepared && !s.alwaysPrepared).length, 'Spells prepared']
  ].map(([value, label]) => `<div class="stat"><b>${esc(value)}</b><small>${esc(label)}</small></div>`).join('')
  const sorted = [...c.spells].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
  const levels = LEVEL_NAMES.map((title, level) => {
    const spells = sorted.filter((s) => s.level === level)
    const slots = level ? c.spellcasting.slotsMax[level - 1] ?? 0 : 0
    if (!spells.length && !slots) return ''
    return `<div class="level"><div class="bar"><span>${title}</span>${slots ? `<span>${esc(slots)} spell slots ${'○'.repeat(Math.min(Number(slots) || 0, 9))}</span>` : ''}</div><div class="names">${spells.map((s) => `<div><i class="dot${isReady(s) ? ' on' : ''}"></i>${esc(s.name)}${s.alwaysPrepared ? ' <small>(always)</small>' : ''}</div>`).join('')}</div></div>`
  }).join('')
  const cards = sorted.filter((s) => s.details && isReady(s)).map((s) => {
    const d = s.details!
    return `<div class="card"><b>${esc(s.name)}</b><br><i>${esc([LEVEL_NAMES[s.level], d.school].filter(Boolean).join(', '))}</i><br><small>${esc([`Time: ${d.castingTime}`, `Range: ${d.range}`, `Components: ${d.components}`, `Duration: ${d.duration}`].join(' · '))}</small><p>${esc(d.description)}</p>${d.higherLevels ? `<p>${esc(d.higherLevels)}</p>` : ''}</div>`
  }).join('')
  return `<section class="extra"><div class="head"><h1>${esc(c.name)}: Spells</h1>${head}</div>${levels}${cards ? `<div class="cols">${cards}</div>` : ''}</section>`
}

function extraPages(c: CharacterFile): string {
  const features = c.customEffects.map((e) => `<div class="entry"><b><i>${esc(e.name)}.</i></b> <small>${esc(e.source)}${e.uses ? `, uses: ${esc(e.uses.max)}` : ''}</small><p>${esc(e.description)}</p></div>`).join('')
  const { carried, attuned } = gear(c)
  const left = [...carried.slice(GEAR_ROWS), ...attuned.slice(ATTUNED_ROWS)]
  const items = left.length ? `<h2>More equipment</h2><p>${esc(left.map((i) => `${i.name} ×${i.quantity}`).join(', '))}</p>` : ''
  if (!features && !items) return ''
  return `<section class="extra"><div class="head"><h1>${esc(c.name)}: Features &amp; Traits</h1></div><div class="cols">${features}</div>${items}</section>`
}

export function sheetFormHtml(c: CharacterFile, template: SheetTemplate): string {
  const values = formValues(c)
  const overlays = boxes(c)
  const pages = template.pages.map((page, i) => {
    const portrait = c.portrait?.startsWith('data:image/') ? page.fields.find((f) => f.name === 'background_portrait_image') : undefined
    return `<section class="sheet"><img class="art" src="data:image/svg+xml,${encodeURIComponent(page.svg)}" alt="">${page.fields.map((f) => fieldHtml(f, values[f.name])).join('')}${portrait ? `<img class="portrait" style="${place(portrait.rect)}" src="${esc(c.portrait)}" alt="">` : ''}${overlays.filter(([p, , html]) => p === i && html).map(([, rect, html]) => `<div class="fit multi box" data-size="7.5" style="${place(rect)};font-size:7.5pt">${html}</div>`).join('')}</section>`
  }).join('')
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>${esc(c.name)}</title><style>
@page { size: 612pt 792pt; margin: 0; }
@page extra { size: 612pt 792pt; margin: 32pt; }
html, body { margin: 0; padding: 0; font-family: Calibri, Carlito, Arial, sans-serif; color: #000; }
.sheet { position: relative; width: 612pt; height: 791pt; overflow: hidden; break-after: page; }
.art { position: absolute; left: 0; top: 0; width: 612pt; height: 792pt; }
.fit { position: absolute; overflow: hidden; line-height: 1.15; }
.single { display: flex; flex-direction: column; justify-content: center; white-space: nowrap; padding: 0 1pt; box-sizing: border-box; }
.multi { white-space: pre-wrap; }
.box { white-space: normal; } .box p { margin: 0 0 4pt; white-space: pre-line; }
.tick { position: absolute; background: #000; border-radius: 50%; transform: scale(.6); }
.portrait { position: absolute; object-fit: contain; }
.extra { page: extra; break-before: page; font-size: 8.5pt; line-height: 1.25; }
.head { display: flex; gap: 6pt; align-items: stretch; background: #e6e6e6; border: 1.5pt solid #222; padding: 7pt; margin-bottom: 9pt; }
h1 { flex: 1; align-self: center; margin: 0; font-size: 14pt; } h2 { font-size: 11pt; margin: 9pt 0 3pt; }
.stat { width: 82pt; text-align: center; } .stat b { display: block; background: #fff; border: 1pt solid #222; border-radius: 5pt; font-size: 11pt; min-height: 16pt; padding: 3pt; }
small { font-size: .85em; } .stat small { text-transform: uppercase; font-size: 6pt; }
.level { break-inside: avoid; margin-bottom: 7pt; } .bar { display: flex; justify-content: space-between; background: #bbb; padding: 2pt 6pt; text-transform: uppercase; font-size: 7.5pt; font-weight: bold; }
.names { display: grid; grid-template-columns: repeat(3, 1fr); gap: 2pt 5pt; margin-top: 2pt; } .names div { background: #eee; border-radius: 3pt; padding: 2pt 4pt; }
.dot { display: inline-block; width: 5pt; height: 5pt; border: .8pt solid #222; border-radius: 50%; margin-right: 4pt; } .dot.on { background: #000; }
.cols { column-count: 2; column-gap: 14pt; margin-top: 6pt; }
.entry, .card { margin-bottom: 7pt; } .card { break-inside: avoid; border-top: 1pt solid #222; padding-top: 2pt; }
.entry p, .card p { margin: 2pt 0 0; white-space: pre-line; }
</style></head><body>${pages}${spellPages(c)}${extraPages(c)}</body></html>`
}

// Run in the print window: shrinks text until it fits its box.
export const FIT_SCRIPT = `for (const el of document.querySelectorAll('.fit')) {
  let size = Number(el.dataset.size)
  const spill = () => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1
  while (size > 4 && spill()) el.style.fontSize = (size -= 0.25) + 'pt'
}`
