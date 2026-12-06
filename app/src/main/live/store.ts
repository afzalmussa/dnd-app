// The party stash and gifts, one file per campaign, in the app data folder. Damaged files are kept, as for DM prep.

import { app } from 'electron'
import { join } from 'node:path'
import { emptyLive, readLive, type LiveData } from '../../shared/rules/partyLoot'
import { readKept, writeKept } from '../dmPrep'
import { activeCampaignId } from '../settings'

export const liveFolder = (): string => join(app.getPath('userData'), 'live')

export const activeLiveFile = (): string => join(liveFolder(), `${activeCampaignId()}.json`)

export const readLiveFile = (path: string): LiveData => readKept(path, readLive, emptyLive)

export const writeLiveFile = (path: string, data: LiveData): void => writeKept(path, data, readLive)

export function mutateLive(path: string, change: (d: LiveData) => LiveData | null): LiveData | null {
  const next = change(readLiveFile(path))
  if (next) writeLiveFile(path, next)
  return next
}
