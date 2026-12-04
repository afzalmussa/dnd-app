// What a character may prepare: the class spell list, the allowed counts from the class table,
// and the spells a subclass keeps always prepared (read from the imported data).

import type { SpellInfo } from '../api'
import { newId } from '../character'
import type { CharacterFile, Land, SpellEntry } from '../schema/character'
import { mod } from './abilities'
import { endConcentration, pactSlots } from './casting'
import type { ClassData, RulesData, SubclassData } from './levelUp'
import { detailsFromSpell, spellKey } from './spellData'

// By name, ignoring "Domain" and the like, so a hand-typed "Light" finds "Light Domain". 2024 wins over legacy.
export function findSubclass(subclasses: SubclassData[], classId: string, name: string): SubclassData | undefined {
  const core = (n: string) => spellKey(n.replace(/\b(domain|path of the|path of|college of|circle of the|circle of|oath of the|oath of)\b/gi, ''))
  const wanted = core(name)
  if (!wanted) return undefined
  const own = subclasses.filter((s) => s.classId === classId).sort((a, b) => Number(b.ruleset === '2024') - Number(a.ruleset === '2024'))
  return own.find((s) => spellKey(s.name) === spellKey(name)) ?? own.find((s) => core(s.name) === wanted)
}

function spellsByKey(spells: SpellInfo[]): Map<string, SpellInfo> {
  const map = new Map<string, SpellInfo>()
  for (const s of spells) if (!map.has(spellKey(s.name)) || s.ruleset === '2024') map.set(spellKey(s.name), s)
  return map
}

export interface AlwaysPrepared {
  spells: { level: number; spell: SpellInfo }[] // level = class level that grants it
  unmatched: string[] // names in the table that are not in the spell data
}

const TABLE_HEADER = /(?:Cleric|Druid|Paladin|Ranger|Sorcerer|Warlock)\s+level\s+(?:Prepared\s+Spells|Circle\s+Spells|Spells?)\s+/gi
const LANDS: Land[] = ['arid', 'polar', 'temperate', 'tropical']

// Spaces are ignored because the scan splits the heading ("TEM PE RATE LAND").
function followsLandName(text: string, index: number, land: Land): boolean {
  return text.slice(0, index).replace(/\s+/g, '').toLowerCase().endsWith(`${land}land`)
}

export function needsLand(sub: SubclassData): boolean {
  return sub.features.some((f) => [...f.text.matchAll(TABLE_HEADER)].some((h) => LANDS.some((land) => followsLandName(f.text, h.index, land))))
}

// Legacy subclasses carry a structured list. 2024 ones only print a table inside the "... Spells"
// feature: "CLERIC LEVEL Prepared Spells 3 Burning Hands, Faerie Fire 5 Daylight, Fireball".
// Circle of the Land prints one such table per land, so it gives nothing until a land is chosen.
export function alwaysPreparedSpells(sub: SubclassData, spells: SpellInfo[], land?: Land): AlwaysPrepared {
  const byKey = spellsByKey(spells)
  const result: AlwaysPrepared = { spells: [], unmatched: [] }
  const add = (level: number, name: string) => {
    const spell = byKey.get(spellKey(name))
    if (spell) result.spells.push({ level, spell })
    else result.unmatched.push(name.trim())
  }

  if (sub.domainSpells?.length) {
    // A 2014 warlock's list only widens what can be chosen; nothing is always prepared.
    if (!sub.classId.includes('warlock')) for (const row of sub.domainSpells) for (const n of row.spells) add(row.level, n)
    return result
  }

  for (const f of sub.features) {
    if (!/always|have the listed spells|spells.*prepared/i.test(f.text)) continue
    const headers = [...f.text.matchAll(TABLE_HEADER)]
    const header = headers.length === 1 ? headers[0] : land && headers.find((h) => followsLandName(f.text, h.index, land))
    if (!header) continue
    const words = f.text.slice(header.index + header[0].length).split(/\s+/)
    let i = 0
    let level = 0
    while (i < words.length && /^\d{1,2}$/.test(words[i]) && Number(words[i]) > level) {
      level = Number(words[i++])
      let more = true
      while (more && i < words.length) {
        // A name never includes a level number (spellKey ignores digits, so stop before one).
        const digit = words.slice(i, i + 6).findIndex((w) => /^\d/.test(w))
        let n = digit >= 0 ? digit : Math.min(6, words.length - i)
        while (n > 0 && !byKey.has(spellKey(words.slice(i, i + n).join(' ')))) n--
        if (n === 0) {
          // Not a known spell: skip to the next comma or level number, or give up if this is ordinary prose.
          const stop = words.slice(i, i + 6).findIndex((w) => w.endsWith(',') || /^\d{1,2}$/.test(w))
          if (stop < 0) break
          const row = /^\d/.test(words[i + stop])
          const end = row ? stop : stop + 1
          if (end === 0) break
          add(level, words.slice(i, i + end).join(' ').replace(/,$/, ''))
          i += end
          more = !row
          continue
        }
        // The longest match must not run across a comma into the next name.
        const cut = words.slice(i, i + n).findIndex((w) => w.endsWith(','))
        if (cut >= 0) n = cut + 1
        add(level, words.slice(i, i + n).join(' ').replace(/,$/, ''))
        more = words[i + n - 1].endsWith(',')
        i += n
      }
    }
  }
  return result
}

const addedNote = (source: string) => `Always prepared (${source})`

// Marks a spell as always prepared, adding it if the character does not have it. False if nothing changed.
export function markAlwaysPrepared(c: CharacterFile, spell: SpellInfo, source: string): boolean {
  const entry = c.spells.find((s) => spellKey(s.name) === spellKey(spell.name))
  if (entry) {
    if (entry.alwaysPrepared && entry.prepared) return false
    if (!entry.alwaysPrepared) entry.markedBy = source
    entry.alwaysPrepared = true
    entry.prepared = true
    return true
  }
  const added: SpellEntry = { id: newId(), spellId: spell.id, name: spell.name, level: spell.level ?? 1, prepared: true, alwaysPrepared: true, notes: addedNote(source), markedBy: source, details: detailsFromSpell(spell) }
  c.spells.push(added)
  return true
}

// A species or class grant, named as printed. False if the spell data does not have it: it is then added by name only.
export function grantSpell(c: CharacterFile, name: string, source: string, spells: SpellInfo[]): boolean {
  const spell = spellsByKey(spells).get(spellKey(name))
  if (spell) markAlwaysPrepared(c, spell, source)
  else if (!c.spells.some((s) => spellKey(s.name) === spellKey(name))) {
    c.spells.push({ id: newId(), spellId: null, name, level: 1, prepared: true, alwaysPrepared: true, markedBy: source, notes: addedNote(source) })
  }
  return !!spell
}

// Changes a druid's land. Spells the old land added are removed; ones the player already had, or wrote
// notes on, stay as ordinary spells. Spells the player marked always prepared, or another of the
// character's subclasses grants, are not touched.
export function setLand(c: CharacterFile, classIndex: number, land: Land, sub: SubclassData, spells: SpellInfo[], rules: Pick<RulesData, 'classes' | 'subclasses'>): void {
  const entry = c.manualValues.classes[classIndex]
  entry.land = land
  const granted = alwaysPreparedSpells(sub, spells, land).spells.filter((x) => x.level <= entry.level)
  const others = characterClasses(c, rules.classes).filter((k) => k.entry !== entry).flatMap((k) => {
    const s = findSubclass(rules.subclasses, k.cls.id, k.entry.subclass)
    return s ? alwaysPreparedSpells(s, spells, k.entry.land).spells.filter((x) => x.level <= k.entry.level) : []
  })
  const keep = new Set([...granted, ...others].map((x) => spellKey(x.spell.name)))
  c.spells = c.spells.filter((s) => {
    if (s.markedBy !== sub.name || !s.alwaysPrepared || keep.has(spellKey(s.name))) return true
    if (s.notes === addedNote(sub.name)) return false
    s.alwaysPrepared = false
    delete s.markedBy
    return true
  })
  const focus = c.state.concentration
  if (focus && !c.spells.some((s) => s.id === focus.spellEntryId)) endConcentration(c)
  for (const x of granted) markAlwaysPrepared(c, x.spell, sub.name)
}

export function characterClasses(c: CharacterFile, classes: ClassData[]) {
  return c.manualValues.classes.filter((x) => x.level > 0).flatMap((entry) => {
    const cls = classes.find((k) => k.name.toLowerCase() === entry.name.toLowerCase())
    return cls ? [{ entry, cls, row: cls.progression.find((r) => r.level === entry.level) }] : []
  })
}

// The highest spell level this class can prepare at this level (0 = cantrips only).
export function maxSpellLevel(cls: ClassData, level: number): number {
  const row = cls.progression.find((r) => r.level === level)
  return (pactSlots(row) ?? row?.spellSlots ?? []).reduce<number>((top, n, i) => (n ? i + 1 : top), 0)
}

// Prepared spells and cantrips: used against allowed. Always-prepared spells do not count.
export function preparedCounts(c: CharacterFile, classes: ClassData[]) {
  let preparedMax = 0
  let cantripMax = 0
  for (const { entry, cls, row } of characterClasses(c, classes)) {
    const prepared = row?.columns['Prepared Spells']
    const cantrips = row?.columns['Cantrips']
    if (typeof prepared === 'number') preparedMax += prepared
    // The Artificer (2014) has no column: Intelligence modifier + half the level, rounded up.
    else if (cls.name === 'Artificer') preparedMax += Math.max(1, mod(c, 'int') + Math.ceil(entry.level / 2))
    if (typeof cantrips === 'number') cantripMax += cantrips
  }
  const counted = c.spells.filter((s) => !s.alwaysPrepared)
  return {
    prepared: counted.filter((s) => s.level > 0 && s.prepared).length,
    preparedMax,
    cantrips: counted.filter((s) => s.level === 0).length,
    cantripMax
  }
}
