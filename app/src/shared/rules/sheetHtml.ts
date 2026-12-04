// The character sheet as a plain printable HTML page, turned into a PDF by the main process.

import { ABILITIES, SKILLS } from '../coreRules'
import type { CharacterFile } from '../schema/character'
import { formatBonus, initiativeBonus, mod, passivePerception, proficiencyBonus, saveBonus, skillBonus } from './abilities'
import { attackBonus, damageExpression } from './attacks'
import { spellAttackBonus, spellSaveDC } from './spellcasting'
import { armorClass, classLabel, maxHp, walkSpeed } from './summary'

export const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`)

function table(head: string[], rows: unknown[][]): string {
  if (!rows.length) return ''
  return `<table><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</table>`
}

const section = (title: string, body: string) => (body ? `<h2>${esc(title)}</h2>${body}` : '')

export function sheetHtml(c: CharacterFile): string {
  const portrait = c.portrait?.startsWith('data:image/') ? `<img src="${esc(c.portrait)}" alt="">` : ''
  const stats = [
    ['Hit points', `${c.state.hpCurrent} / ${maxHp(c)}`], ['Armor Class', armorClass(c)], ['Speed', walkSpeed(c)],
    ['Initiative', formatBonus(initiativeBonus(c))], ['Proficiency', formatBonus(proficiencyBonus(c))],
    ['Passive Perception', passivePerception(c)],
    ['Spell save DC', spellSaveDC(c)], ['Spell attack', spellAttackBonus(c) === null ? null : formatBonus(spellAttackBonus(c)!)]
  ].filter(([, v]) => v !== null && v !== undefined && v !== '')
  const p = c.proficiencies
  const lists = [
    ['Armor', p.armor], ['Weapons', p.weapons], ['Tools', p.tools], ['Languages', p.languages],
    ['Resistances', c.defenses.resistances], ['Immunities', c.defenses.immunities], ['Senses', c.senses], ['Conditions', c.state.conditions]
  ] as [string, string[]][]
  const slots = c.spellcasting.slotsMax.map((n, i) => (n ? `Level ${i + 1}: ${n}` : '')).filter(Boolean).join(', ')

  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>${esc(c.name)}</title><style>
body { font: 10pt/1.35 Georgia, serif; color: #111; margin: 0; }
h1 { margin: 0; } h2 { font-size: 12pt; border-bottom: 1px solid #800; color: #800; margin: 12px 0 4px; break-after: avoid; }
table { border-collapse: collapse; width: 100%; } th, td { border: 1px solid #bbb; padding: 2px 5px; text-align: left; vertical-align: top; }
tr { break-inside: avoid; } img { float: right; max-width: 110px; max-height: 110px; }
.stats span { display: inline-block; margin-right: 14px; } p { margin: 3px 0; white-space: pre-wrap; }
</style></head><body>
${portrait}<h1>${esc(c.name)}</h1>
<p>${esc([classLabel(c), c.speciesName, c.backgroundName, c.player && `played by ${c.player}`].filter(Boolean).join(' · '))}</p>
<p class="stats">${stats.map(([k, v]) => `<span>${esc(k)}: <b>${esc(v)}</b></span>`).join('')}</p>
${section('Abilities', table(['Ability', 'Score', 'Modifier', 'Saving throw'], ABILITIES.map((a) => [a.name, c.abilityScores[a.id], formatBonus(mod(c, a.id)), `${formatBonus(saveBonus(c, a.id))}${p.savingThrows.includes(a.id) ? ' (proficient)' : ''}`])))}
${section('Skills', `<p class="stats">${SKILLS.map((s) => `<span>${esc(s.name)} <b>${esc(formatBonus(skillBonus(c, s.id)))}</b>${p.skills[s.id] === 'expertise' ? ' (expertise)' : p.skills[s.id] === 'proficient' ? ' (proficient)' : ''}</span>`).join(' ')}</p>`)}
${section('Proficiencies and defences', lists.filter(([, v]) => v.length).map(([k, v]) => `<p><b>${esc(k)}:</b> ${esc(v.join(', '))}</p>`).join(''))}
${section('Attacks', table(['Name', 'Attack', 'Damage', 'Mastery', 'Range', 'Notes'], c.attacks.map((a) => [a.name, formatBonus(attackBonus(c, a)), `${damageExpression(c, a)} ${a.damageType}`, a.mastery, a.range, a.notes])))}
${section('Spells', (slots ? `<p><b>Spell slots:</b> ${esc(slots)}</p>` : '') + table(['Level', 'Spell', 'Prepared', 'Casting time', 'Range', 'Duration', 'Notes'], [...c.spells].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)).map((s) => [s.level || 'Cantrip', s.name, s.alwaysPrepared ? 'Always' : s.prepared || s.level === 0 ? 'Yes' : '', s.details?.castingTime, s.details?.range, s.details?.duration, s.notes])))}
${section('Features and traits', c.customEffects.map((e) => `<p><b>${esc(e.name)}</b> <i>${esc(e.source)}</i>${e.uses ? ` (uses: ${esc(e.uses.max)})` : ''}<br>${esc(e.description)}</p>`).join(''))}
${section('Inventory', table(['Item', 'Qty', 'Equipped', 'Notes'], c.inventory.map((i) => [i.name, i.quantity, i.equipped ? 'Yes' : '', i.notes])) + `<p><b>Coins:</b> ${esc(Object.entries(c.coins).map(([k, v]) => `${v} ${k}`).join(', '))}</p>`)}
${section('Notes', Object.entries(c.notes).filter(([, v]) => v.trim()).map(([k, v]) => `<p><b>${esc(k)}</b><br>${esc(v)}</p>`).join(''))}
</body></html>`
}
