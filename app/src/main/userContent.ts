// Your own content: corrections to imported entries and homebrew, saved as separate files in the
// content folder (default: %APPDATA%\DnD Character Manager\user-content). The imported data pack is
// never written to. An entry here with the same id as an imported one replaces it ("edited"); a new
// id adds an entry ("homebrew"). Point the content folder at a shared Drive folder to share it.

import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse, readText } from './dmPrep'
import { loadSettings } from './settings'

export const CONTENT_KINDS = ['spell', 'feat', 'item', 'class', 'subclass', 'species', 'background', 'monster'] as const
export type ContentKind = (typeof CONTENT_KINDS)[number]

export const PACK_FILE: Record<ContentKind, string> = {
  spell: 'spells.json', feat: 'feats.json', item: 'items.json', class: 'classes.json',
  subclass: 'subclasses.json', species: 'species.json', background: 'backgrounds.json', monster: 'monsters.json'
}

function folder(): string {
  const dir = loadSettings().contentFolder
  mkdirSync(dir, { recursive: true })
  return dir
}

function fileFor(kind: ContentKind): string {
  if (!CONTENT_KINDS.includes(kind)) throw new Error(`Unknown content kind: ${kind}`)
  return join(folder(), PACK_FILE[kind])
}

// Empty when there is no file. Throws when there is one that cannot be read, so a save never writes over it.
function readEntries(file: string): any[] {
  const text = readText(file)
  if (text === null) return []
  const data = parse(text)?.value
  if (!Array.isArray(data)) throw new Error(`${file} cannot be read, so it was not changed. Wait for it to finish syncing, or repair or move it.`)
  return data
}

export function loadUserEntries(kind: ContentKind): any[] {
  const file = fileFor(kind)
  try {
    return readEntries(file)
  } catch {
    return [] // a damaged file should not stop the app; the editor shows only the book entries
  }
}

function change(kind: ContentKind, id: string, add: object[]): void {
  const file = fileFor(kind)
  const entries = [...readEntries(file).filter((e) => e.id !== id), ...add]
  writeFileSync(`${file}.tmp`, JSON.stringify(entries, null, 1), { encoding: 'utf-8', flush: true })
  renameSync(`${file}.tmp`, file)
}

export function saveUserEntry(kind: ContentKind, entry: { id: string }): void {
  if (!entry.id || typeof entry.id !== 'string') throw new Error('The entry needs an id.')
  change(kind, entry.id, [entry])
}

export function deleteUserEntry(kind: ContentKind, id: string): void {
  change(kind, id, [])
}
