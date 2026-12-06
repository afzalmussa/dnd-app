// Backs up this PC's characters, corrections, notes, DM prep and live table files into one zip in a folder you choose
// (normally a Google Drive folder). The newest 15 backups are kept. To restore, unzip a backup and copy
// the folders back to where Settings says they live; dm-prep and live go into the app's data folder, with the app closed.
// Map pictures are not zipped: they never change, so each one is copied once to <backup folder>/map-images.

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { BackupSummary } from '../shared/api'
import { prepFolder } from './dmPrep'
import { liveFolder } from './live/store'
import { copyMapImages, mapImagesRoot } from './mapImages'
import { loadSettings, saveSettings, type Settings } from './settings'
import { buildZip, type ZipEntry } from './zip'

const KEEP = 15
const PREFIX = 'DnD-backup-'

function collect(dir: string, into: string, out: ZipEntry[]): void {
  if (!existsSync(dir)) return
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name)
    if (e.isDirectory()) collect(full, `${into}/${e.name}`, out)
    else if (e.isFile()) out.push({ name: `${into}/${e.name}`, data: readFileSync(full), modified: statSync(full).mtime })
  }
}

// A failure is kept in settings (backupError) so Settings shows it, and thrown to the caller.
export async function runBackup(): Promise<BackupSummary> {
  const s = loadSettings()
  if (!s.backupFolder) throw new Error('Choose a backup folder first (Settings).')
  try {
    const summary = await backUpTo(s)
    saveSettings({ lastBackup: summary.at, backupError: null })
    return summary
  } catch (e) {
    saveSettings({ backupError: `The last backup failed (${new Date().toLocaleString()}): ${(e as Error).message}` })
    throw e
  }
}

async function backUpTo(s: Settings): Promise<BackupSummary> {
  const entries: ZipEntry[] = []
  collect(s.saveFolder, 'characters', entries)
  collect(s.contentFolder, 'user-content', entries)
  collect(s.notesFolder, 'notes', entries)
  collect(prepFolder(), 'dm-prep', entries) // every campaign, damaged copies included
  collect(liveFolder(), 'live', entries) // party stash and gifts, likewise
  mkdirSync(s.backupFolder, { recursive: true })
  const stamp = new Date().toISOString().slice(0, 16).replace('T', '-').replace(':', '')
  const file = join(s.backupFolder, `${PREFIX}${stamp}.zip`)
  const zip = buildZip(entries)
  writeFileSync(`${file}.tmp`, zip)
  renameSync(`${file}.tmp`, file) // a half-written backup never has the real name
  const old = readdirSync(s.backupFolder).filter((n) => n.startsWith(PREFIX) && n.endsWith('.zip')).sort().reverse().slice(KEEP)
  for (const n of old) unlinkSync(join(s.backupFolder, n))
  const pictures = await copyMapImages(mapImagesRoot(), join(s.backupFolder, 'map-images'))
  return { file, files: entries.length, bytes: zip.length, removed: old.length, pictures, at: new Date().toISOString() }
}

// Once a day, after the window opens, if a backup folder is set. A failure is shown in Settings (backupError).
export async function backupIfDue(): Promise<void> {
  const s = loadSettings()
  if (!s.backupFolder) return
  const last = s.lastBackup ? Date.parse(s.lastBackup) : 0
  if (Date.now() - last < 20 * 3600 * 1000) return
  try {
    await runBackup()
  } catch {
    // kept in backupError; tried again next time the app opens
  }
}
