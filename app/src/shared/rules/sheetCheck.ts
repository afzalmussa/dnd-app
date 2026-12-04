// "Check sheet against the books": class and subclass features the character should have but does
// not, and always-prepared subclass spells that are missing, unmarked or no longer on the list.
// Nothing changes until the player applies the ticked fixes.

import type { CharacterFile } from '../schema/character'
import { SPELL_GRANT_SOURCES } from './creator/grants'
import { classFeatureEffect, subclassFeatureEffect, type RulesData } from './levelUp'
import { alwaysPreparedSpells, characterClasses, findSubclass, markAlwaysPrepared } from './spellPrep'
import { spellKey } from './spellData'

export interface SheetFix {
  id: string
  group: 'Missing features' | 'Always-prepared spells' | 'Outdated spells'
  label: string
  detail: string
  apply: (c: CharacterFile) => void
}

export function checkSheet(character: CharacterFile, data: RulesData): { fixes: SheetFix[]; warnings: string[] } {
  const fixes: SheetFix[] = []
  const warnings: string[] = []
  const have = new Set(character.customEffects.map((e) => spellKey(e.name.replace(/\(.*?\)/g, ''))))
  const expected = new Set<string>() // spells some subclass keeps always prepared
  const classText: string[] = []
  let listsRead = false

  const classes = characterClasses(character, data.classes)
  for (const c of character.manualValues.classes.filter((x) => x.level > 0)) {
    if (!classes.some((k) => k.entry === c)) warnings.push(`Class "${c.name}" is not in the book data, so it was not checked.`)
  }
  for (const { entry, cls, row } of classes) {
    const offer = (name: string, detail: string, make: () => CharacterFile['customEffects'][number]) => {
      const key = spellKey(name)
      if (/abilityscoreimprovement|epicboon|subclass(feature)?$/.test(key) || have.has(key)) return
      have.add(key)
      const effect = make()
      fixes.push({ id: `feature.${cls.id}.${key}`, group: 'Missing features', label: `${name} (${effect.source})`, detail, apply: (c) => { c.customEffects.push(effect) } })
    }
    for (const f of cls.features.filter((x) => x.level <= entry.level)) {
      classText.push(f.text)
      offer(f.name, f.text, () => classFeatureEffect(cls.name, f, row))
    }
    if (!entry.subclass) continue
    const sub = findSubclass(data.subclasses, cls.id, entry.subclass)
    if (!sub) {
      warnings.push(`Subclass "${entry.subclass}" is not in the book data, so it was not checked.`)
      continue
    }
    for (const f of sub.features.filter((x) => x.level !== null && x.level <= entry.level)) offer(f.name, f.text, () => subclassFeatureEffect(sub, f))

    const list = alwaysPreparedSpells(sub, data.spells, entry.land)
    if (list.unmatched.length) warnings.push(`${sub.name}: not found in the spell data: ${list.unmatched.join(', ')}.`)
    if (list.spells.length) listsRead = true
    for (const { level, spell } of list.spells.filter((x) => x.level <= entry.level)) {
      expected.add(spellKey(spell.name))
      const mine = character.spells.find((s) => spellKey(s.name) === spellKey(spell.name))
      if (mine?.alwaysPrepared && mine.prepared) continue
      fixes.push({
        id: `spell.${spellKey(spell.name)}`, group: 'Always-prepared spells',
        label: mine ? `Mark ${spell.name} as always prepared` : `Add ${spell.name}`,
        detail: `${sub.name}, ${cls.name} level ${level}. Does not count against prepared spells.`,
        apply: (c) => { markAlwaysPrepared(c, spell, sub.name) }
      })
    }
  }

  if (listsRead) {
    for (const s of character.spells) {
      const claimed = s.alwaysPrepared || /always prepared/i.test(s.notes)
      if (s.markedBy && [character.speciesName, ...SPELL_GRANT_SOURCES].includes(s.markedBy)) continue // set by the creator
      // A class feature can also grant a spell (e.g. Hunter's Mark), so one it names is left alone.
      if (!claimed || expected.has(spellKey(s.name)) || classText.some((t) => t.toLowerCase().includes(s.name.toLowerCase()))) continue
      fixes.push({
        id: `outdated.${s.id}`, group: 'Outdated spells', label: `Remove ${s.name}`,
        detail: 'Marked always prepared, but not on your subclass list at this level (often left over from a 2014 sheet).',
        apply: (c) => { c.spells = c.spells.filter((x) => x.id !== s.id) }
      })
    }
  }
  return { fixes, warnings }
}

export function applyFixes(character: CharacterFile, fixes: SheetFix[]): CharacterFile {
  const copy: CharacterFile = JSON.parse(JSON.stringify(character))
  for (const f of fixes) f.apply(copy)
  return copy
}
