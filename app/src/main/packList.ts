// A list kept in one data-pack file. Missing or unreadable (the import was never run) gives [].

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export function readPackList(folder: string | null, relative: string): unknown[] {
  if (!folder) return []
  try {
    const list: unknown = JSON.parse(readFileSync(join(folder, relative), 'utf-8'))
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}
