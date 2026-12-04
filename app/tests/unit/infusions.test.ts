import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readPackList } from '../../src/main/packList'
import type { InfusionInfo } from '../../src/shared/api'
import { normalizeCharacter } from '../../src/shared/character'
import { infusedCount, infusionLimits, learnableInfusions, removeItem, setInfused } from '../../src/shared/rules/infusions'
import type { ClassData } from '../../src/shared/rules/levelUp'
import { makeCharacter } from './helpers'

const artificer: ClassData = {
  id: 'class.artificer.test', name: 'Artificer', hitDie: 8, subclassLevel: 3, spellcasting: null, features: [],
  progression: [{ level: 6, proficiencyBonus: 3, featuresPrinted: [], columns: { 'Infusions Known': 6, 'Infused Items': 3 }, spellSlots: null }]
}

const character = () => makeCharacter((c) => {
  c.manualValues.classes = [{ name: 'Artificer', subclass: '', level: 6, hitDie: 8 }]
  c.inventory = ['a', 'b', 'c', 'd'].map((id) => ({ id, itemId: null, name: id, quantity: 1, weight: 0, equipped: false, attuned: false, notes: '' }))
  c.infusions = [1, 2, 3, 4].map((n) => ({ id: `i${n}`, infusionId: `infusion.${n}`, name: `Infusion ${n}`, itemRowId: null }))
})

describe('infusionLimits', () => {
  it('reads the class table row for the artificer level', () => {
    expect(infusionLimits(character(), artificer)).toEqual({ known: 6, infused: 3 })
  })
  it('is zero without an Artificer', () => {
    expect(infusionLimits(makeCharacter(), artificer)).toEqual({ known: 0, infused: 0 })
    expect(infusionLimits(character(), undefined)).toEqual({ known: 0, infused: 0 })
  })
})

describe('setInfused', () => {
  const full = () => {
    const c = character()
    for (const [id, row] of [['i1', 'a'], ['i2', 'b'], ['i3', 'c']]) expect(setInfused(c, id, row, 3)).toBe(true)
    return c
  }
  it('refuses a fourth infused item, but lets an infusion move or end', () => {
    const c = full()
    expect(setInfused(c, 'i4', 'd', 3)).toBe(false)
    expect(c.infusions![3].itemRowId).toBeNull()
    expect(setInfused(c, 'i1', 'd', 3)).toBe(true)
    expect(setInfused(c, 'i1', null, 3)).toBe(true)
    expect(setInfused(c, 'i4', 'd', 3)).toBe(true)
  })
  it('refuses an item that already holds one, and rows that do not exist', () => {
    const c = character()
    setInfused(c, 'i1', 'a', 3)
    expect(setInfused(c, 'i2', 'a', 3)).toBe(false)
    expect(setInfused(c, 'i1', 'a', 3)).toBe(true)
    expect(setInfused(c, 'i2', 'gone', 3)).toBe(false)
    expect(setInfused(c, 'gone', 'b', 3)).toBe(false)
  })
  it('removing the inventory item frees the infusion', () => {
    const c = full()
    removeItem(c, 'a')
    expect(c.inventory.map((i) => i.id)).toEqual(['b', 'c', 'd'])
    expect(c.infusions![0].itemRowId).toBeNull()
    expect(infusedCount(c)).toBe(2)
  })
  it('keeps the infusions through a save and load', () => {
    const c = full()
    expect(normalizeCharacter(JSON.parse(JSON.stringify(c))).infusions).toEqual(c.infusions)
  })
})

describe('learnableInfusions', () => {
  const info = (id: string, minLevel: number, text = ''): InfusionInfo => ({ id, name: id, minLevel, item: '', attunement: false, text })
  const all = [info('infusion.1', 0), info('free', 0), info('late', 10), info('infusion.2', 0, 'You can learn this infusion multiple times.')]
  it('offers what the level allows, repeating only what says it can repeat', () => {
    expect(learnableInfusions(character(), all, 6, 6).map((i) => i.id)).toEqual(['free', 'infusion.2'])
    expect(learnableInfusions(character(), all, 10, 6).map((i) => i.id)).toEqual(['free', 'late', 'infusion.2'])
  })
  it('offers nothing at the known limit', () => {
    expect(learnableInfusions(character(), all, 10, 4)).toEqual([])
  })
})

describe('readPackList', () => {
  const folder = mkdtempSync(join(tmpdir(), 'dnd-pack-'))
  mkdirSync(join(folder, 'tce'))
  writeFileSync(join(folder, 'tce', 'good.json'), '[{"id":"x"}]')
  writeFileSync(join(folder, 'tce', 'bad.json'), '{not json')
  writeFileSync(join(folder, 'tce', 'object.json'), '{}')
  it('reads a list', () => {
    expect(readPackList(folder, 'tce/good.json')).toEqual([{ id: 'x' }])
  })
  it('gives [] for a missing or unreadable file, or no data pack', () => {
    for (const file of ['tce/none.json', 'tce/bad.json', 'tce/object.json', 'tce']) expect(readPackList(folder, file)).toEqual([])
    expect(readPackList(null, 'tce/good.json')).toEqual([])
  })
})
