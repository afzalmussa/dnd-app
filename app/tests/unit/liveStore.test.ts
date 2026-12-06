import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mutateLive, readLiveFile, writeLiveFile } from '../../src/main/live/store'
import { emptyLive, sendGift, stashAdd, type LiveData } from '../../src/shared/rules/partyLoot'

const filled: LiveData = sendGift(
  stashAdd(emptyLive(), { item: { name: 'Tin whistle', quantity: 1, weight: 0, notes: '', itemId: null } }, 's1'),
  'c1', { kind: 'condition', condition: 'Prone' }, 'g1', 5
)

describe('the live file', () => {
  let dir = ''
  let path = ''
  const damaged = () => readdirSync(dir).filter((f) => f.startsWith('main.damaged-'))
  const damagedText = () => readFileSync(join(dir, damaged()[0]), 'utf8')
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'live-')); path = join(dir, 'main.json') })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('is empty when missing, and round trips', () => {
    expect(readLiveFile(path)).toEqual(emptyLive())
    writeLiveFile(path, filled)
    expect(readLiveFile(path)).toEqual(filled)
    writeLiveFile(path, filled)
    expect(readdirSync(dir)).toEqual(['main.json'])
  })

  it('renames an unreadable file and never writes over it', () => {
    writeFileSync(path, '{')
    expect(readLiveFile(path)).toEqual(emptyLive())
    expect(damaged()).toHaveLength(1)
    writeLiveFile(path, filled)
    expect(damaged()).toHaveLength(1)
    expect(damagedText()).toBe('{')
  })

  it('keeps a file damaged after it was read', () => {
    writeFileSync(path, 'half')
    writeLiveFile(path, filled)
    expect(damagedText()).toBe('half')
  })

  it('copies a file with a bad gift before the first write', () => {
    const text = JSON.stringify({ ...filled, gifts: [...filled.gifts, { id: 'bad' }] })
    writeFileSync(path, text)
    mutateLive(path, (d) => d)
    mutateLive(path, (d) => d)
    expect(damaged()).toHaveLength(1)
    expect(damagedText()).toBe(text)
    expect(readLiveFile(path)).toEqual(filled)
  })

  it('throws on a read error that is not a missing file', () => {
    expect(() => readLiveFile(dir)).toThrow()
  })

  it('writes the change, and nothing for null', () => {
    writeLiveFile(path, emptyLive())
    const old = new Date(2020, 0, 1)
    utimesSync(path, old, old)
    expect(mutateLive(path, () => null)).toBeNull()
    expect(statSync(path).mtime).toEqual(old)
    expect(mutateLive(path, () => filled)).toEqual(filled)
    expect(readLiveFile(path)).toEqual(filled)
  })
})
