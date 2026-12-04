import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readPackList } from '../../src/main/packList'
import { searchDocs, searchIndex, type SearchDoc } from '../../src/shared/rules/search'

const doc = (name: string, text = ''): SearchDoc => ({ id: name, kind: 'spell', name, detail: '', text })
const docs = [doc('Ward of the pronghorn'), doc('Shove', 'The target falls prone.'), doc('Overprone'), doc('Prone'), doc('Light', 'Sheds light.')]

describe('searchDocs', () => {
  it('ranks names that start with the words, then names that contain them, then text', () => {
    expect(searchDocs(docs, 'prone').map((d) => d.name)).toEqual(['Prone', 'Overprone', 'Shove'])
    expect(searchDocs(docs, 'pro').map((d) => d.name)).toEqual(['Prone', 'Overprone', 'Ward of the pronghorn', 'Shove'])
  })

  it('ignores case and surrounding spaces', () => {
    expect(searchDocs(docs, '  PRONE ').map((d) => d.name)).toEqual(['Prone', 'Overprone', 'Shove'])
  })

  it('needs two characters', () => {
    expect(searchDocs(docs, 'p')).toEqual([])
    expect(searchDocs(docs, ' p ')).toEqual([])
    expect(searchDocs(docs, '')).toEqual([])
    expect(searchDocs(docs, 'pr').length).toBeGreaterThan(0)
  })

  it('stops at the limit, keeping the best matches', () => {
    expect(searchDocs(docs, 'pro', 2).map((d) => d.name)).toEqual(['Prone', 'Overprone'])
  })
})

describe('searchIndex', () => {
  const index = searchIndex({
    spells: [{ id: 's', name: 'Test Bolt', level: 1, school: 'Evocation', castingTime: 'Action', range: '60 feet', components: { v: true, s: false, m: false, material: null }, duration: 'Instantaneous', text: 'A bolt.', higherLevels: 'Bigger.', source: { book: 'phb24' } }],
    items: [{ id: 'i', name: 'Test Club', category: 'weapon', cost: '1 SP', weight: '2 lb.', weapon: { damage: '1d4', damageType: 'Bludgeoning', properties: ['Light'], mastery: 'Slow' }, source: { book: 'phb24' } }],
    feats: [{ id: 'f', name: 'Old Feat', text: 'Old.', supersededBy: 'f2', source: { book: 'tce' } }],
    classes: [{ id: 'c', name: 'Wizard', features: [{ id: 'cf', name: 'Recovery', level: 1, text: 'Recover.' }] }],
    subclasses: [{ id: 'sc', name: 'Test School', classId: 'c', features: [{ id: 'sf', name: 'Ward', level: 3, text: 'Warded.' }] }],
    conditions: [{ id: 'k', name: 'Prone', text: 'Down.' }],
    monsters: [{ id: 'm', name: 'Test Goblin', size: 'Small', creatureType: 'Fey', alignment: 'Neutral', ac: 15, hp: { average: 10, dice: '3d6' }, speed: '30 ft.', abilities: { str: { score: 8, mod: -1, save: -1 } }, senses: 'Darkvision 60 ft.', cr: '1/4', sections: { actions: [{ name: 'Stab', text: 'Hits.' }] } }]
  })
  const find = (name: string) => index.find((d) => d.name === name)!

  it('writes each entry out as plain text', () => {
    expect(find('Test Bolt').text).toBe('Casting time: Action\nRange: 60 feet\nComponents: V\nDuration: Instantaneous\n\nA bolt.\n\nBigger.')
    expect(find('Test Club').text).toBe('Cost: 1 SP\nWeight: 2 lb.\nDamage: 1d4 Bludgeoning\nProperties: Light\nMastery: Slow')
    expect(find('Recovery')).toMatchObject({ kind: 'feature', detail: 'Wizard 1', text: 'Recover.' })
    expect(find('Ward')).toMatchObject({ kind: 'feature', detail: 'Wizard: Test School 3' })
    expect(find('Test Goblin').text).toBe('Small Fey, Neutral\nAC: 15\nHP: 10 (3d6)\nSpeed: 30 ft.\nSTR 8 (-1, save -1)\nSenses: Darkvision 60 ft.\nCR: 1/4\n\nACTIONS\nStab. Hits.')
  })

  it('leaves out feats a newer book replaced', () => {
    expect(index.some((d) => d.name === 'Old Feat')).toBe(false)
  })

  it('copes with a data pack that has nothing in it', () => {
    expect(searchIndex({})).toEqual([])
    expect(readPackList(mkdtempSync(join(tmpdir(), 'search-')), 'phb24/conditions.json')).toEqual([])
  })
})
