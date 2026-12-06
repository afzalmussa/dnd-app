// The DM view's data (read-only) and the shared campaign clock.

import { existsSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Campaign } from '../shared/api'
import { MAX_WEATHER, mergeCampaign, readCalendar } from '../shared/rules/calendar'
import { partyMember, unreadableMember, type PartyMember } from '../shared/rules/party'
import { readCharacterFile } from './characterFiles'
import { parse, readText } from './dmPrep'
import { PLAYER_EDITION } from './edition'
import { getSaveFolder, loadSettings } from './settings'

export const CAMPAIGN_FILE = 'campaign.json'

// Opens every character file in the DM folder for reading only. This never writes there.
function dmSheets(): { fileName: string; result: ReturnType<typeof readCharacterFile> }[] {
  if (PLAYER_EDITION) return [] // the DM view is not in the players' build
  const folder = loadSettings().dmFolder
  if (!existsSync(folder)) return []
  return readdirSync(folder)
    .filter((name) => name.endsWith('.json') && name !== CAMPAIGN_FILE)
    .sort()
    .map((fileName) => ({ fileName, result: readCharacterFile(join(folder, fileName)) }))
}

export function listParty(): PartyMember[] {
  return dmSheets().map(({ fileName, result }) => (result.ok ? partyMember(fileName, result.character) : unreadableMember(fileName, result.error)))
}

// Character id to name, for the live table. The first file wins if two share an id.
export function partyIndex(): Map<string, string> {
  const index = new Map<string, string>()
  for (const { result } of dmSheets()) if (result.ok && !index.has(result.character.id)) index.set(result.character.id, result.character.name)
  return index
}

// Null when there is no file. Throws when there is one that cannot be read, perhaps half synced.
function readCampaignFile(path: string): Record<string, unknown> | null {
  const text = readText(path)
  if (text === null) return null
  const data = parse(text)?.value
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new Error(`${path} cannot be read, so it was not changed. Wait for it to finish syncing, or repair or delete it.`)
  }
  return data as Record<string, unknown>
}

export function getCampaign(): Campaign | null {
  try {
    const data = readCampaignFile(join(getSaveFolder(), CAMPAIGN_FILE))
    if (typeof data?.gameMinutes !== 'number') return null
    const calendar = readCalendar(data.calendar)
    const weather = typeof data.weather === 'string' ? data.weather.slice(0, MAX_WEATHER) : ''
    return { gameMinutes: data.gameMinutes, ...(calendar && { calendar }), ...(weather && { weather }) }
  } catch {
    return null
  }
}

// Only the DM's app writes the campaign file. It is saved in the save folder so a shared Drive folder carries it.
function writeCampaign(change: (file: Record<string, unknown> | null, path: string) => Partial<Campaign>): void {
  if (loadSettings().role !== 'dm') throw new Error('Only the DM can change the campaign clock.')
  const path = join(getSaveFolder(), CAMPAIGN_FILE)
  const file = readCampaignFile(path)
  const next = mergeCampaign(file, change(file, path))
  writeFileSync(`${path}.tmp`, JSON.stringify(next, null, 2), { encoding: 'utf8', flush: true })
  renameSync(`${path}.tmp`, path)
}

export function setCampaign(change: Partial<Campaign>): void {
  writeCampaign(() => change)
}

// Added to the time in the file as it is now, so two quick clicks both count.
export function advanceCampaign(by: number): void {
  if (!Number.isFinite(by)) throw new Error('Type how many minutes to advance.')
  writeCampaign((file, path) => {
    const now = file?.gameMinutes === undefined ? 0 : file.gameMinutes
    if (!Number.isFinite(now)) throw new Error(`${path} has a game time that is not a number, so it was not changed. Repair it, or press Reset.`)
    return { gameMinutes: (now as number) + by }
  })
}
