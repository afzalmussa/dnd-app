// The main-process files that hold the DM's own work, in a temporary folder.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runBackup } from '../../src/main/backup'
import { advanceCampaign, setCampaign } from '../../src/main/party'
import { deleteUserEntry, loadUserEntries, saveUserEntry } from '../../src/main/userContent'

const at = vi.hoisted(() => ({ root: '', role: 'dm' }))
vi.mock('electron', () => ({ app: { getPath: () => at.root } }))
vi.mock('../../src/main/settings', () => {
  const folder = (name: string) => `${at.root}/${name}`
  return {
    loadSettings: () => ({ role: at.role, saveFolder: folder('characters'), contentFolder: folder('content'), notesFolder: folder('notes'), backupFolder: folder('backups') }),
    saveSettings: () => undefined, getSaveFolder: () => folder('characters'), activeCampaignId: () => 'main'
  }
})

beforeEach(() => { at.root = mkdtempSync(join(tmpdir(), 'dnd-main-')); at.role = 'dm'; mkdirSync(join(at.root, 'characters')) })
afterEach(() => rmSync(at.root, { recursive: true, force: true }))

describe('backup', () => {
  it('takes the prep of every campaign, damaged copies included', () => {
    mkdirSync(join(at.root, 'dm-prep'))
    const names = ['main.json', 'other.json', 'main.damaged-1.json']
    for (const n of names) writeFileSync(join(at.root, 'dm-prep', n), '{}')
    const zip = readFileSync(runBackup().file)
    for (const n of names) expect(zip.includes(`dm-prep/${n}`)).toBe(true)
  })
  it('takes the map pictures of every campaign', () => {
    mkdirSync(join(at.root, 'map-images', 'other'), { recursive: true })
    writeFileSync(join(at.root, 'map-images', 'other', 'a.png'), 'x')
    expect(readFileSync(runBackup().file).includes('map-images/other/a.png')).toBe(true)
  })
})

describe('your own content', () => {
  const file = () => join(at.root, 'content', 'monsters.json')
  it('starts from nothing when there is no file', () => {
    saveUserEntry('monster', { id: 'a' })
    saveUserEntry('monster', { id: 'b' })
    deleteUserEntry('monster', 'a')
    expect(loadUserEntries('monster')).toEqual([{ id: 'b' }])
  })
  it('never writes over a file it cannot read', () => {
    mkdirSync(join(at.root, 'content'))
    for (const text of ['[{"id": "precious"', '{"id": "precious"}', '']) {
      writeFileSync(file(), text)
      expect(loadUserEntries('monster')).toEqual([])
      expect(() => saveUserEntry('monster', { id: 'a' })).toThrow(/not changed/)
      expect(() => deleteUserEntry('monster', 'a')).toThrow(/not changed/)
      expect(readFileSync(file(), 'utf8')).toBe(text)
    }
    rmSync(file())
    mkdirSync(file()) // any read error but "not there"
    expect(() => saveUserEntry('monster', { id: 'a' })).toThrow()
  })
  it('reads a file saved with a byte order mark', () => {
    mkdirSync(join(at.root, 'content'))
    writeFileSync(file(), '\uFEFF[{"id":"old"}]')
    saveUserEntry('monster', { id: 'a' })
    expect(loadUserEntries('monster')).toEqual([{ id: 'old' }, { id: 'a' }])
  })
})

describe('advancing the campaign clock', () => {
  const file = () => join(at.root, 'characters', 'campaign.json')
  const stored = () => JSON.parse(readFileSync(file(), 'utf8'))
  it('adds to what the file holds, every time', () => {
    advanceCampaign(60)
    advanceCampaign(60)
    expect(stored()).toEqual({ gameMinutes: 120 })
    writeFileSync(file(), '{"weather":"Fog"}')
    advanceCampaign(5)
    expect(stored()).toEqual({ gameMinutes: 5, weather: 'Fog' })
  })
  it('writes nothing over a game time that is not a number, or a file it cannot read', () => {
    for (const text of ['{"gameMinutes":"90"}', '{"gameMinutes":null}', '{"gameMinutes":1e999}', '{"gameMinutes": 9']) {
      writeFileSync(file(), text)
      expect(() => advanceCampaign(60)).toThrow(/not changed/)
      expect(readFileSync(file(), 'utf8')).toBe(text)
    }
    writeFileSync(file(), '{"gameMinutes":"90"}')
    setCampaign({ gameMinutes: 0 }) // Reset still repairs a bad value
    expect(stored()).toEqual({ gameMinutes: 0 })
  })
  it('is only for the DM, and only by a number', () => {
    expect(() => advanceCampaign(NaN)).toThrow()
    at.role = 'player'
    expect(() => advanceCampaign(60)).toThrow(/Only the DM/)
    expect(existsSync(file())).toBe(false)
  })
})
