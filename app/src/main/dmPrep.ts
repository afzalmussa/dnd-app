// The DM's prep file, one per campaign, in the app data folder. It holds work that exists nowhere else,
// so a save never replaces anything it could not read: that is renamed or copied to <id>.damaged-<time>.json first.

import { app } from 'electron'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { emptyPrep, readPrep, type DmPrep } from '../shared/rules/dmPrep'
import { PLAYER_EDITION } from './edition'
import { activeCampaignId } from './settings'

export const prepFile = (dir: string, id: string): string => join(dir, `${id}.json`)

export const prepFolder = (): string => join(app.getPath('userData'), 'dm-prep')

export const activePrepFile = (): string => prepFile(prepFolder(), activeCampaignId())

// Null when there is no file. Any other read error is thrown, so a locked file is never taken for an empty one.
export function readText(path: string): string | null {
  try {
    return readFileSync(path, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
}

export function parse(text: string): { value: unknown } | null {
  try {
    return { value: JSON.parse(text.replace(/^﻿/, '')) } // Notepad may add a byte order mark
  } catch {
    return null
  }
}

export function damagedName(path: string): string {
  let time = Date.now()
  const name = () => path.replace(/\.json$/, `.damaged-${time}.json`)
  while (existsSync(name())) time++
  return name()
}

export function readPrepFile(path: string): DmPrep {
  const text = readText(path)
  if (text === null) return emptyPrep()
  const parsed = parse(text)
  if (parsed) return readPrep(parsed.value)
  renameSync(path, damagedName(path))
  return emptyPrep()
}

export function writePrepFile(path: string, prep: DmPrep): void {
  const text = readText(path)
  if (text !== null) {
    const parsed = parse(text)
    if (!parsed) renameSync(path, damagedName(path))
    else if (!isDeepStrictEqual(readPrep(parsed.value), parsed.value)) copyFileSync(path, damagedName(path)) // this save drops what readPrep skipped
  }
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(`${path}.tmp`, JSON.stringify(prep, null, 2), { encoding: 'utf8', flush: true })
  renameSync(`${path}.tmp`, path)
}

export function getDmPrep(): DmPrep {
  return PLAYER_EDITION ? emptyPrep() : readPrepFile(activePrepFile())
}

export function saveDmPrep(prep: DmPrep): void {
  if (PLAYER_EDITION) throw new Error("The players' app has no DM prep.")
  writePrepFile(activePrepFile(), prep)
}
