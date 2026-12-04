// The toolbar search: turns whatever this build ships into plain-text entries, and ranks them (pure).

import { componentsText } from './spellData'

export interface SearchDoc {
  id: string
  kind: 'spell' | 'item' | 'feat' | 'feature' | 'condition' | 'monster'
  name: string
  detail: string
  text: string
}

// Names that start with the words come first, then names that contain them, then text that does.
export function searchDocs(docs: SearchDoc[], query: string, limit = 30): SearchDoc[] {
  const words = query.trim().toLowerCase()
  if (words.length < 2) return []
  const ranked: SearchDoc[][] = [[], [], []]
  for (const doc of docs) {
    const at = doc.name.toLowerCase().indexOf(words)
    if (at >= 0) ranked[at === 0 ? 0 : 1].push(doc)
    else if (doc.text.toLowerCase().includes(words)) ranked[2].push(doc)
  }
  return ranked.flatMap((group) => group.sort((a, b) => a.name.localeCompare(b.name))).slice(0, limit)
}

// Raw data-pack entries (and your own homebrew, which may leave fields out).
type Raw = Record<string, any>
export interface SearchContent {
  spells?: Raw[]
  items?: Raw[]
  feats?: Raw[]
  classes?: Raw[]
  subclasses?: Raw[]
  conditions?: Raw[]
  monsters?: Raw[]
}

const facts = (pairs: [string, unknown][]) => pairs.filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => `${k}: ${v}`).join('\n')
const blocks = (...parts: unknown[]) => parts.filter(Boolean).join('\n\n')
const joined = (...parts: unknown[]) => parts.filter(Boolean).join(', ')
const signed = (n: number) => (n >= 0 ? `+${n}` : `${n}`)

function spellText(s: Raw): string {
  return blocks(
    facts([['Casting time', s.castingTime], ['Range', s.range], ['Components', componentsText({ components: s.components ?? null })], ['Duration', s.duration]]),
    s.text, s.higherLevels
  )
}

function itemText(i: Raw): string {
  return blocks(
    facts([
      ['Cost', i.cost], ['Weight', i.weight], ['Rarity', i.magic?.rarity], ['Attunement', i.attunement ? 'required' : null],
      ['Damage', i.weapon && joined([i.weapon.damage, i.weapon.damageType].filter(Boolean).join(' '))],
      ['Properties', i.weapon?.properties?.join(', ')], ['Mastery', i.weapon?.mastery],
      ['Armor Class', i.armor?.armorClassPrinted], ['Ability', i.tool?.ability], ['Utilize', i.tool?.utilize]
    ]),
    i.text
  )
}

export function monsterText(m: Raw): string {
  const abilities = Object.entries<any>(m.abilities ?? {}).map(([k, a]) => `${k.toUpperCase()} ${a.score} (${signed(a.mod)}, save ${signed(a.save)})`).join('\n')
  const sections = Object.entries<any[]>(m.sections ?? {})
    .filter(([, list]) => list?.length)
    .map(([title, list]) => [title.replace(/([A-Z])/g, ' $1').toUpperCase(), ...list.map((e) => `${e.name}. ${e.text}`)].join('\n'))
  return blocks(
    [
      joined([m.size, m.creatureType].filter(Boolean).join(' '), m.alignment),
      facts([['AC', m.ac], ['Initiative', m.initiative && signed(m.initiative.bonus)], ['HP', m.hp && `${m.hp.average} (${m.hp.dice})`], ['Speed', m.speed]]),
      abilities,
      facts([['Skills', m.skills], ['Resistances', m.resistances], ['Vulnerabilities', m.vulnerabilities], ['Immunities', m.immunities], ['Gear', m.gear], ['Senses', m.senses], ['Languages', m.languages], ['CR', m.cr]])
    ].filter(Boolean).join('\n'),
    ...sections
  )
}

export function searchIndex(content: SearchContent): SearchDoc[] {
  const entry = (kind: SearchDoc['kind'], e: Raw, detail: unknown[], text: string): SearchDoc =>
    ({ id: e.id, kind, name: e.name ?? '', detail: detail.filter(Boolean).join(' · '), text })
  const classNames = new Map((content.classes ?? []).map((c) => [c.id, c.name]))
  const features = (owner: Raw, label: string) => (owner.features ?? []).map((f: Raw) => entry('feature', f, [`${label} ${f.level ?? ''}`.trim(), owner.source?.book], f.text ?? ''))
  return [
    ...(content.conditions ?? []).map((c) => entry('condition', c, [], c.text ?? '')),
    ...(content.spells ?? []).map((s) => entry('spell', s, [s.level === 0 ? 'Cantrip' : s.level && `Level ${s.level}`, s.school, s.source?.book], spellText(s))),
    ...(content.items ?? []).map((i) => entry('item', i, [i.category, i.source?.book], itemText(i))),
    // A legacy feat the 2024 book replaced is left out, as everywhere else in the app.
    ...(content.feats ?? []).filter((f) => !f.supersededBy).map((f) => entry('feat', f, [f.category, f.source?.book], blocks(f.prerequisite?.printed && `Prerequisite: ${f.prerequisite.printed}`, f.text))),
    ...(content.classes ?? []).flatMap((c) => features(c, c.name)),
    ...(content.subclasses ?? []).flatMap((s) => features(s, [classNames.get(s.classId), s.name].filter(Boolean).join(': '))),
    ...(content.monsters ?? []).map((m) => entry('monster', m, [m.cr && `CR ${m.cr}`, m.source?.book], monsterText(m)))
  ]
}
