import { describe, expect, it } from 'vitest'
import type { DmPrep } from '../../src/shared/rules/dmPrep'
import { newMap } from '../../src/shared/rules/maps'
import { setPlayersMove, shareMap, sharedMap } from '../../src/shared/rules/playerMap'

const img = { id: 'a'.repeat(64) + '.png', width: 100, height: 100 }
const prep = (): DmPrep => ({ encounters: [], tables: [], scenes: [], maps: [newMap('A', img, 'a'), newMap('B', img, 'b'), newMap('C', img, 'c')] })

describe('sharing a map with players', () => {
  it('shareMap shares one map at a time', () => {
    const p = shareMap(shareMap(prep(), 'a', true), 'b', true)
    expect(p.maps![0].players).toEqual({ shared: false, move: true })
    expect(p.maps![1].players).toEqual({ shared: true, move: true })
    expect(sharedMap(p)?.id).toBe('b')
  })

  it('sharing again keeps move off once the DM turned it off', () => {
    let p = setPlayersMove(shareMap(prep(), 'a', true), 'a', false)
    p = shareMap(shareMap(p, 'a', false), 'a', true)
    expect(p.maps![0].players).toEqual({ shared: true, move: false })
  })

  it('sharedMap is null when nothing is shared', () => {
    expect(sharedMap(prep())).toBeNull()
    expect(sharedMap(shareMap(shareMap(prep(), 'a', true), 'a', false))).toBeNull()
  })

  it('shareMap leaves untouched maps without a players key', () => {
    const p = shareMap(prep(), 'a', true)
    expect('players' in p.maps![1]).toBe(false)
    expect('players' in p.maps![2]).toBe(false)
    expect('players' in prep().maps![0]).toBe(false) // input not mutated
  })
})
