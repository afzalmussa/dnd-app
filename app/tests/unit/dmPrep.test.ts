import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { prepFile, readPrepFile, writePrepFile } from '../../src/main/dmPrep'
import { emptyPrep, enemySummary, readPrep, type DmPrep } from '../../src/shared/rules/dmPrep'
import { addMonsters, emptyEncounter, saveFight, type MonsterStats } from '../../src/shared/rules/encounter'

const beast = { id: 'monster.mudpup.user', name: 'Mudpup', hp: { average: 9, dice: '2d8' }, ac: 12, xp: 25 } as MonsterStats
const fight = saveFight(addMonsters(emptyEncounter(), beast, 2), 'Ford')
const table = { id: 't1', name: 'Odds', text: '1 a\n2 b' }
const scene = { id: 's1', name: 'Gate', page: { area: 'notes' as const, path: 'Gate.md' }, music: null, loops: [], encounterId: null }
const good: DmPrep = { encounters: [fight], tables: [table], scenes: [scene] }

describe('reading DM prep', () => {
  it('gives an empty prep for nothing or nonsense', () => {
    expect(readPrep(null)).toEqual(emptyPrep())
    expect(readPrep({ encounters: 'x' })).toEqual(emptyPrep())
  })

  it('drops malformed entries one by one and keeps the rest', () => {
    const p = readPrep({
      encounters: [{ id: 'e', enemies: [] }, { ...fight, enemies: [...fight.enemies, null, { name: 'half' }] }],
      tables: [{ id: 't2', name: 'Bad', text: 5 }, table],
      scenes: [{ ...scene, page: { area: 'secret', path: 'x' } }, scene, { ...scene, loops: [{ id: 'l' }] }]
    })
    expect(p).toEqual(good)
  })

  it('adds no story lists to a prep file that has none', () => {
    const old = { encounters: [], tables: [], scenes: [] }
    expect(readPrep(old)).toStrictEqual(old)
  })

  it('reads quests and NPCs, dropping bad ones', () => {
    const quest = { id: 'q', title: 'Mend the weir', status: 'active', revealed: false, text: '', dmNotes: '' }
    const npc = { id: 'n', name: 'Old Tam', revealed: true, text: '', dmNotes: '' }
    const p = readPrep({ quests: [quest, { ...quest, id: 'r', status: 'x' }, null], npcs: [{ ...npc, revealed: 'yes' }, npc] })
    expect(p.quests).toEqual([quest])
    expect(p.npcs).toEqual([npc])
  })

  it('keeps the lair mark on saved enemies', () => {
    const lair = { ...good, encounters: [{ ...fight, enemies: [{ ...fight.enemies[0], inLair: true }] }] }
    expect(readPrep(lair).encounters[0].enemies[0].inLair).toBe(true)
  })

  it('names the enemies of a saved fight with counts', () => {
    const bear = { ...fight.enemies[0], id: 'x', monsterId: null, name: 'Bear' }
    expect(enemySummary([...fight.enemies, bear], new Map())).toBe('Mudpup ×2, Bear')
  })
})

const img = { id: 'a'.repeat(64) + '.png', width: 100, height: 80 }
const token = { id: 'k', label: 'Gob', color: '#f00', size: 1, col: 2, row: 3, hidden: false, owner: null }
const map = {
  id: 'm1', name: 'Cave', image: img, grid: { size: 10, offsetX: 0, offsetY: 0, show: true, feet: 5 },
  fog: { on: true, cells: '' }, tokens: [token], templates: [], pins: []
}

describe('maps, handouts and screen in prep', () => {
  it('a stage 4a prep has no maps, handouts or screen keys and reads back deep-equal', () => {
    const old = { ...good }
    expect(readPrep(old)).toStrictEqual(old)
    expect('maps' in readPrep(old) || 'handouts' in readPrep(old) || 'screen' in readPrep(old)).toBe(false)
  })

  it('a map with a token whose col is a string keeps the map and drops the token', () => {
    const p = readPrep({ ...good, maps: [{ ...map, tokens: [{ ...token, col: '2' }, token] }] })
    expect(p.maps).toEqual([map])
  })

  it('a map whose image id is ../x.png is dropped', () => {
    expect(readPrep({ ...good, maps: [{ ...map, image: { ...img, id: '../x.png' } }, map] }).maps).toEqual([map])
  })

  it('a handout whose image id is not a hash name is dropped', () => {
    const h = { id: 'h', title: 'Letter', text: 'Hi', image: img }
    expect(readPrep({ ...good, handouts: [{ ...h, image: { ...img, id: 'x.png' } }, h] }).handouts).toEqual([h])
  })

  it('a bad screen setting reads as blank', () => {
    expect(readPrep({ ...good, screen: { show: { kind: 'map' }, initiative: true, enemyNames: false } }).screen)
      .toEqual({ show: { kind: 'blank' }, initiative: false, enemyNames: false })
    const s = { show: { kind: 'map', id: 'm1' }, initiative: true, enemyNames: false }
    expect(readPrep({ ...good, screen: s }).screen).toEqual(s)
  })

  it('a hand-edited map with a bad grid, and tokens with bad size or cell, are dropped without throwing', () => {
    const bad = (grid: object) => ({ ...map, id: 'b', grid: { ...map.grid, ...grid } })
    const maps = [bad({ size: 0 }), bad({ size: 5 }), bad({ offsetX: 11 }), bad({ feet: 0 }), bad({ size: 2000 }), map]
    expect(() => readPrep({ ...good, maps })).not.toThrow()
    expect(readPrep({ ...good, maps }).maps).toEqual([map])
    const tokens = [{ ...token, size: 0 }, { ...token, size: 5 }, { ...token, size: 1.5 }, { ...token, col: 1.5 }, { ...token, row: 0.5 }, token]
    expect(readPrep({ ...good, maps: [{ ...map, tokens }] }).maps).toEqual([map])
  })

  it('a stage 4b map without players reads back deep-equal', () => {
    const p = readPrep({ ...good, maps: [map] })
    expect(p.maps).toStrictEqual([map])
    expect('players' in p.maps![0]).toBe(false)
  })

  it('a map with players: "yes" is kept without players', () => {
    const p = readPrep({ ...good, maps: [{ ...map, players: 'yes' }] })
    expect(p.maps).toStrictEqual([map])
  })

  it('players { shared: true, move: false } round-trips', () => {
    const m = { ...map, players: { shared: true, move: false } }
    expect(readPrep({ ...good, maps: [m] }).maps).toStrictEqual([m])
  })

  it('a map round-trips with an unknown extra field kept', () => {
    const extra = { ...map, future: { a: 1 }, tokens: [{ ...token, later: true }] }
    expect(readPrep({ ...good, maps: [extra] }).maps).toEqual([extra])
  })
})

describe('the prep file', () => {
  let dir: string
  let path: string
  const damaged = () => readdirSync(dir).filter((f) => f.startsWith('main.damaged-'))
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'dm-prep-')); path = prepFile(join(dir), 'main') })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('round-trips, and is empty before the first save', () => {
    expect(readPrepFile(path)).toEqual(emptyPrep())
    writePrepFile(path, good)
    writePrepFile(path, good)
    expect(readPrepFile(path)).toEqual(good)
    expect(readdirSync(dir)).toEqual(['main.json']) // no .tmp left, no needless copies
  })

  it('renames a damaged file and never writes over it', () => {
    writeFileSync(path, '{"encounters": [')
    expect(readPrepFile(path)).toEqual(emptyPrep())
    expect(existsSync(path)).toBe(false)
    writePrepFile(path, good)
    expect(damaged()).toHaveLength(1)
    expect(readFileSync(join(dir, damaged()[0]), 'utf8')).toBe('{"encounters": [')
  })

  it('keeps a file damaged after it was read', () => {
    writeFileSync(path, 'half')
    writePrepFile(path, good)
    expect(readFileSync(join(dir, damaged()[0]), 'utf8')).toBe('half')
    expect(readPrepFile(path)).toEqual(good)
  })

  it('keeps a copy before a save would remove entries it could not read', () => {
    const text = JSON.stringify({ ...good, tables: [table, { id: 't2', name: 'Typo', txt: 'precious' }] })
    writeFileSync(path, text)
    writePrepFile(path, readPrepFile(path))
    expect(readFileSync(join(dir, damaged()[0]), 'utf8')).toBe(text)
    expect(readPrepFile(path)).toEqual(good)
  })

  it('reads a file saved with a byte order mark', () => {
    writeFileSync(path, '﻿' + JSON.stringify(good))
    expect(readPrepFile(path)).toEqual(good)
  })

  it('does not treat a file it cannot open as empty', () => {
    expect(() => readPrepFile(dir)).toThrow() // a folder: any error but "not there"
  })
})
