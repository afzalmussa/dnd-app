import { describe, expect, it } from 'vitest'
import { scenePlan, type Scene } from '../../src/shared/rules/dmPrep'

const scene: Scene = {
  id: 's1', name: 'Mill at dusk',
  page: { area: 'notes', path: 'Places/Mill.md' },
  music: { id: '0:Calm.wav', name: 'Calm', url: 'audio-file://m0/Calm.wav' },
  loops: [{ id: 'Ambience/wind.wav', name: 'Wind', url: 'u1' }, { id: 'Ambience/crickets.wav', name: 'Crickets', url: 'u2' }],
  encounterId: 'f1'
}
const all = {
  pages: new Set(['notes/Places/Mill.md']),
  sounds: new Set(['Ambience/wind.wav', 'Ambience/crickets.wav']),
  encounters: new Set(['f1']),
  music: new Set(['0:Calm.wav'])
}

describe('scenePlan', () => {
  it('finds nothing missing when every part is there', () => {
    expect(scenePlan(scene, all).missing).toEqual([])
  })

  it('names a deleted page, a missing loop, a deleted fight and a missing song', () => {
    expect(scenePlan(scene, { ...all, pages: new Set(['party/Places/Mill.md']) }).missing).toEqual(['page Places/Mill.md'])
    expect(scenePlan(scene, { ...all, sounds: new Set(['Ambience/wind.wav']) }).missing).toEqual(['sound Crickets'])
    expect(scenePlan(scene, { ...all, encounters: new Set() }).missing).toEqual(['the saved fight (deleted)'])
    expect(scenePlan(scene, { ...all, music: new Set() }).missing).toEqual(['music Calm'])
    expect(scenePlan(scene, { pages: new Set(), sounds: new Set(), encounters: new Set(), music: new Set() }).missing).toHaveLength(5)
  })

  it('does not check music when the music lists are not given', () => {
    const { music: _, ...rest } = all
    expect(scenePlan(scene, rest).missing).toEqual([])
  })

  it('finds nothing missing in a scene with nothing set', () => {
    const empty: Scene = { id: 's2', name: 'Empty', page: null, music: null, loops: [], encounterId: null }
    expect(scenePlan(empty, { pages: new Set(), sounds: new Set(), encounters: new Set(), music: new Set() }).missing).toEqual([])
  })
})
