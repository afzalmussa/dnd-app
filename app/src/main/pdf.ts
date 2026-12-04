// PDF export: the printable page is loaded in a hidden window with scripts off and printed.

import { app, BrowserWindow } from 'electron'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileNameFor } from '../shared/character'
import { sheetHtml } from '../shared/rules/sheetHtml'
import type { CharacterFile } from '../shared/schema/character'
import { writeCharacterFile } from './characterFiles'

export async function renderPdf(character: CharacterFile): Promise<Buffer> {
  const folder = mkdtempSync(join(app.getPath('temp'), 'sheet-'))
  const window = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true } })
  try {
    const page = join(folder, 'sheet.html')
    writeFileSync(page, sheetHtml(character), 'utf8')
    await window.loadFile(page)
    return await window.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { top: 0.5, bottom: 0.5, left: 0.5, right: 0.5 } })
  } finally {
    window.destroy()
    rmSync(folder, { recursive: true, force: true })
  }
}

// PDF and character file side by side; sending again replaces them.
export async function sendToFolder(folder: string, character: CharacterFile): Promise<string> {
  const name = fileNameFor(character)
  writeFileSync(join(folder, name.replace(/\.json$/, '.pdf')), await renderPdf(character))
  writeCharacterFile(join(folder, name), character)
  return folder
}
