// The homebrew monster form: pure changes to a monster entry. Each returns a copy, so fields the form
// has no input for are kept.

type Entry = Record<string, any>

export const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha']
export const SECTIONS = { traits: 'Traits', actions: 'Actions', bonusActions: 'Bonus actions', reactions: 'Reactions', legendaryActions: 'Legendary actions' }

const copy = (m: Entry): Entry => JSON.parse(JSON.stringify(m))
const modOf = (score: number) => Math.floor((score - 10) / 2)

export function blankMonster(): Entry {
  return {
    id: '', kind: 'monster', name: '', source: { book: 'user', ruleset: '2024', page: null, ocrUsed: false, flags: [] },
    size: 'Medium', creatureType: '', alignment: '', ac: null, acNote: null, initiative: null, hp: null, speed: '30 ft.',
    abilities: Object.fromEntries(ABILITIES.map((a) => [a, { score: 10, mod: 0, save: 0 }])),
    skills: null, resistances: null, vulnerabilities: null, immunities: null, senses: '', languages: '', cr: null, xp: null, pb: null,
    sections: Object.fromEntries(Object.keys(SECTIONS).map((s) => [s, []]))
  }
}

export function copyAsNew(entry: Entry): Entry {
  const { _origin, ...out } = copy(entry)
  return { ...out, id: '', name: `${out.name ?? ''} (copy)`, source: { ...out.source, book: 'user', page: null, flags: [] } }
}

// A save equal to the old modifier has no proficiency, so it follows the score.
export function setScore(m: Entry, ability: string, score: number): Entry {
  const out = copy(m)
  const old = out.abilities?.[ability] ?? { score: 10, mod: 0, save: 0 }
  const mod = modOf(score)
  out.abilities = { ...out.abilities, [ability]: { ...old, score, mod, save: old.save === old.mod ? mod : old.save } }
  return out
}

const LINE = /Legendary Action Uses:\s*(\d+)(?:\s*\((\d+) in Lair\))?/i
const isUses = (e: Entry) => !e.name && LINE.test(e.text ?? '')

export function legendaryUses(m: Entry): { uses: number; lair: number | null } | null {
  const found = (m.sections?.legendaryActions ?? []).find(isUses)?.text.match(LINE)
  return found ? { uses: Number(found[1]), lair: found[2] ? Number(found[2]) : null } : null
}

export function withLegendaryUses(m: Entry, uses: number | null, lair: number | null): Entry {
  const out = copy(m)
  const list: Entry[] = out.sections?.legendaryActions ?? []
  const at = list.findIndex(isUses)
  if (uses === null) {
    if (at >= 0) list.splice(at, 1)
  } else {
    const line = `Legendary Action Uses: ${uses}${lair === null ? '' : ` (${lair} in Lair)`}`
    if (at >= 0) list[at].text = list[at].text.replace(LINE, line)
    else list.unshift({ name: '', text: `${line}.` })
  }
  out.sections = { ...out.sections, legendaryActions: list }
  return out
}
