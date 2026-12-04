// PDF export: the printable page is loaded in a hidden window and printed. The page's own scripts are
// blocked by its content security policy; the app only runs the text-fitting step in it.

import { app, BrowserWindow } from 'electron'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileNameFor } from '../shared/character'
import { FIT_SCRIPT, sheetFormHtml, type SheetTemplate } from '../shared/rules/sheetForm'
import { sheetHtml } from '../shared/rules/sheetHtml'
import type { CharacterFile } from '../shared/schema/character'
import { writeCharacterFile } from './characterFiles'
import { dataPackFolder } from './dataPack'
import { attachCharacter } from './pdfImport'

// The D&D-style blank sheet, if it was made (tools/sheet_template). Without it the plain layout is used.
function loadTemplate(): SheetTemplate | null {
  const folder = dataPackFolder()
  if (!folder) return null
  try {
    const template = JSON.parse(readFileSync(join(folder, 'sheet-template', 'template.json'), 'utf8')) as SheetTemplate
    return Array.isArray(template.pages) ? template : null
  } catch {
    return null
  }
}

// The character is attached to the end of the file, so the app can import its own PDFs exactly.
export async function renderPdf(character: CharacterFile): Promise<Buffer> {
  return attachCharacter(await printSheet(character), character)
}

async function printSheet(character: CharacterFile): Promise<Buffer> {
  const folder = mkdtempSync(join(app.getPath('temp'), 'sheet-'))
  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true } })
  try {
    const page = join(folder, 'sheet.html')
    const template = loadTemplate()
    writeFileSync(page, template ? sheetFormHtml(character, template) : sheetHtml(character), 'utf8')
    await window.loadFile(page)
    if (!template) return await window.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { top: 0.5, bottom: 0.5, left: 0.5, right: 0.5 } })
    await window.webContents.executeJavaScript(FIT_SCRIPT)
    return await window.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true })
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
