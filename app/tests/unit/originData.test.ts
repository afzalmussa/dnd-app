import { describe, expect, it } from 'vitest'
import { toBackgroundInfo, toSpeciesInfo } from '../../src/shared/rules/originData'

describe('species and backgrounds from the data pack', () => {
  it('reads size options, speed, trait levels and choices', () => {
    const info = toSpeciesInfo({
      id: 'species.testfolk.phb24', name: 'Testfolk', source: { ruleset: '2024' }, creatureType: 'Humanoid',
      size: 'Medium (about 5 feet) or Small (about 3 feet), chosen when you select this species', speed: '35 feet',
      traits: [{ id: 'feature.testfolk.hop.phb24', name: 'Hop', level: 5, text: 'You hop.' }],
      darkvisionFeet: 60, resistances: ['Poison'], spells: [{ level: 1, name: 'Light' }], spellAbilityOptions: ['cha'],
      choices: [{ id: 'kind', prompt: 'Kind', options: [{ id: 'a', name: 'A', text: 'A.', resistance: 'Fire' }] }]
    })
    expect(info).toMatchObject({ legacy: false, creatureType: 'Humanoid', sizeOptions: ['Medium', 'Small'], speedFeet: 35 })
    expect(info.traits).toEqual([{ id: 'feature.testfolk.hop.phb24', name: 'Hop', level: 5, text: 'You hop.' }])
    expect(info).toMatchObject({ darkvisionFeet: 60, resistances: ['Poison'], spells: [{ level: 1, name: 'Light' }], spellAbilityOptions: ['cha'] })
    expect(info.choices[0].options[0].resistance).toBe('Fire')
  })

  it('gives homebrew species with missing fields usable defaults', () => {
    expect(toSpeciesInfo({ id: 'species.mine.user', name: 'Mine' })).toEqual({
      id: 'species.mine.user', name: 'Mine', legacy: false, creatureType: 'Humanoid', sizeOptions: ['Medium'], speedFeet: 30, traits: [], choices: [], resistances: [], spells: [], spellAbilityOptions: []
    })
  })

  it('marks a 2014 background legacy and keeps its granted feat', () => {
    expect(toBackgroundInfo({
      id: 'background.testling.bgg', name: 'Testling', source: { ruleset: '2014' }, abilityOptions: [], originFeatId: null,
      grantedFeat: 'Test Feat', skillProficiencies: ['History'], toolProficiency: null, equipment: 'A rock'
    })).toEqual({
      id: 'background.testling.bgg', name: 'Testling', legacy: true, abilityOptions: [], originFeatId: null, originFeatChoice: null,
      grantedFeat: 'Test Feat', skillProficiencies: ['History'], toolProficiency: null, equipment: 'A rock'
    })
  })
})
