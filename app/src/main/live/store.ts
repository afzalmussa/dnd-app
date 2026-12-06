// The party stash and gifts, one file per campaign, in the app data folder. Damaged files are kept, as for DM prep.

import { app } from 'electron'
import { copyFileSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { emptyLive, readLive, type LiveData } from '../../shared/rules/partyLoot'
import { damagedName, parse, readText } from '../dmPrep'
import { activeCampaignId } from '../settings'

export const liveFolder = (): string => join(app.getPath('userData'), 'live')

export const activeLiveFile = (): string => join(liveFolder(), `${activeCampaignId()}.json`)

export function readLiveFile(path: string): LiveData {
  const text = readText(path)
  if (text === null) return emptyLive()
  const parsed = parse(text)
  if (parsed) return readLive(parsed.value)
  renameSync(path, damagedName(path))
  return emptyLive()
}

export function writeLiveFile(path: string, data: LiveData): void {
  const text = readText(path)
  if (text !== null) {
    const parsed = parse(text)
    if (!parsed) renameSync(path, damagedName(path))
    else if (!isDeepStrictEqual(readLive(parsed.value), parsed.value)) copyFileSync(path, damagedName(path)) // this write drops or zeroes what readLive refused
  }
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(`${path}.tmp`, JSON.stringify(data, null, 2), { encoding: 'utf8', flush: true })
  renameSync(`${path}.tmp`, path)
}

export function mutateLive(path: string, change: (d: LiveData) => LiveData | null): LiveData | null {
  const next = change(readLiveFile(path))
  if (next) writeLiveFile(path, next)
  return next
}
