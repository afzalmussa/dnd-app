// Reading a character from a PDF: either one this app exported (the character is attached to the end
// of the file) or a sheet from Aurora Builder (a fillable form).

import { readFileSync, statSync } from 'node:fs'
import { normalizeCharacter } from '../shared/character'
import type { SpellInfo } from '../shared/api'
import { characterFromAurora, type AuroraSheet } from '../shared/rules/auroraSheet'
import type { ClassData, RulesData, SubclassData } from '../shared/rules/levelUp'
import type { CharacterFile } from '../shared/schema/character'
import { getClassData, listSpells } from './dataPack'

const MARK = '\n%DNDCHAR '
const MAX_BYTES = 30 * 1024 * 1024

export function attachCharacter(pdf: Buffer, character: CharacterFile): Buffer {
  // The undo history stays out: it holds earlier copies of the sheet and could push the PDF past MAX_BYTES.
  const { levelUndo: _, ...sheet } = character
  return Buffer.concat([pdf, Buffer.from(`${MARK}${Buffer.from(JSON.stringify(sheet), 'utf8').toString('base64')}\n`)])
}

function attachedCharacter(pdf: Buffer): CharacterFile | null {
  const at = pdf.lastIndexOf(MARK)
  if (at < 0) return null
  const text = pdf.subarray(at + MARK.length).toString('latin1').split('\n')[0]
  return normalizeCharacter(JSON.parse(Buffer.from(text, 'base64').toString('utf8')))
}

async function readSheet(bytes: Buffer): Promise<AuroraSheet> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0 })
  try {
    const doc = await task.promise
    const sheet: AuroraSheet = { fields: {}, page1: [] }
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      for (const a of await page.getAnnotations()) {
        const value = Array.isArray(a.fieldValue) ? a.fieldValue[0] : a.fieldValue
        if (a.fieldName && typeof value === 'string' && value && value !== 'Off') sheet.fields[a.fieldName] ??= value
      }
      if (n === 1) {
        const height = page.getViewport({ scale: 1 }).height
        for (const item of (await page.getTextContent()).items) {
          if ('str' in item) sheet.page1.push({ text: item.str, x: item.transform[4], y: height - item.transform[5], size: item.height || 7 })
        }
      }
    }
    return sheet
  } finally {
    await task.destroy()
  }
}

export async function characterFromPdf(path: string): Promise<CharacterFile> {
  if (statSync(path).size > MAX_BYTES) throw new Error('The PDF is too large to be a character sheet.')
  const bytes = readFileSync(path)
  const own = attachedCharacter(bytes)
  if (own) return own
  const sheet = await readSheet(bytes)
  if (!sheet.fields.details_build && !sheet.fields.details_character_name) {
    throw new Error('This PDF is not a fillable Aurora Builder sheet or a sheet exported by this app, so it cannot be read. Scans and pictures of sheets are not supported.')
  }
  const classData = getClassData()
  const data: RulesData = { classes: classData.classes as ClassData[], subclasses: classData.subclasses as SubclassData[], feats: [], spells: listSpells() as SpellInfo[], weapons: [] }
  return characterFromAurora(sheet, data)
}
