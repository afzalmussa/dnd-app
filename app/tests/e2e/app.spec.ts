import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { execSync } from 'node:child_process'
import { request as httpRequest } from 'node:http'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'

// A WAV file of silence, so the music player has something it can really play.
function silence(seconds: number): Buffer {
  const rate = 8000
  const data = Buffer.alloc(rate * seconds)
  const h = Buffer.alloc(44)
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22)
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate, 28); h.writeUInt16LE(1, 32); h.writeUInt16LE(8, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40)
  return Buffer.concat([h, data.fill(128)])
}

// Every launch: a table opened in a test listens on 127.0.0.1 only.
const ENV = { ...process.env, DND_LIVE_TEST_LOOPBACK: '1' } as Record<string, string>

// Each test gets its own empty app-data folder, with settings written for it, so nothing real is touched.
// open: a character to open; none opens a blank sheet; null leaves the character list open.
async function launch(role: 'player' | 'dm', seed?: (root: string) => void, open?: string | null, entry = '.'): Promise<{ app: ElectronApplication; page: Page; root: string }> {
  const root = mkdtempSync(join(tmpdir(), 'dnd-e2e-'))
  const folder = (name: string) => { const p = join(root, name); mkdirSync(p, { recursive: true }); return p }
  const audio = folder('audio')
  mkdirSync(join(audio, 'Ambience'), { recursive: true })
  writeFileSync(join(audio, 'Ambience', 'test_rain.wav'), Buffer.alloc(64))
  mkdirSync(join(root, 'music'), { recursive: true })
  for (const n of ['First song', 'Second song']) writeFileSync(join(root, 'music', `${n}.wav`), silence(20))
  const settings = {
    saveFolder: folder('characters'), contentFolder: folder('content'), role, dmFolder: folder('characters'),
    notesFolder: folder('notes'), partyWikiFolder: folder('party'), privateFolder: '', playerFolders: {},
    audioFolder: audio, backupFolder: folder('backups'), lastBackup: null, sendFolder: folder('send'),
    musicFolders: [{ name: 'Battle', folder: join(root, 'music') }]
  }
  seed?.(root)
  const userData = folder('userdata')
  writeFileSync(join(userData, 'settings.json'), JSON.stringify(settings))
  const app = await electron.launch({ args: [entry, `--user-data-dir=${userData}`], cwd: process.cwd(), env: ENV })
  const page = await app.firstWindow()
  await page.waitForSelector('.toolbar')
  if (role === 'player') {
    // The DM's build never opens the character list by itself, even when set to player. The players' build does.
    if (entry === '.') {
      await expect(page.locator('.picker-backdrop')).toHaveCount(0)
      await page.getByRole('button', { name: 'Characters' }).click()
    }
    if (open === null) return { app, page, root }
    if (open) await page.locator('.picker-list li', { hasText: open }).getByRole('button', { name: 'Open' }).click()
    else await page.getByRole('button', { name: 'Blank sheet' }).click()
    await expect(page.locator('.picker-backdrop')).toHaveCount(0)
  }
  return { app, page, root }
}

test('a player has no DM screens', async () => {
  const { app, page } = await launch('player')
  await expect(page.getByRole('button', { name: 'Wiki' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Encounters' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Sound' })).toHaveCount(0)
  await app.close()
})

test('the DM sees the sound board and can search monsters', async () => {
  const { app, page } = await launch('dm')
  await page.getByRole('button', { name: 'Sound' }).click()
  await page.getByRole('button', { name: 'Ambience' }).click()
  await expect(page.getByRole('button', { name: /Test rain/ })).toBeVisible()
  await page.getByRole('button', { name: 'Encounters' }).click()
  await page.getByPlaceholder(/Add enemy/).fill('adult dragon')
  await expect(page.locator('.enemy-menu .link-row').first()).toContainText('Adult')
  await app.close()
})

test("the DM sees an encounter's difficulty", async () => {
  test.skip(!existsSync(join(process.cwd(), '..', 'data-pack', 'dmg', 'encounter-xp.json')), 'Needs data-pack/dmg/encounter-xp.json: run the DMG import (README).')
  const ranger = { schemaVersion: 1, id: 'e2erated', name: 'Test Scout', manualValues: { classes: [{ name: 'Ranger', subclass: '', level: 3, hitDie: 10 }], maxHp: 25 } }
  const { app, page } = await launch('dm', (r) => writeFileSync(join(r, 'characters', 'test-scout-e2erat.json'), JSON.stringify(ranger)))
  await page.getByRole('button', { name: 'Encounters' }).click()
  await expect(page.locator('tr.pc')).toContainText('Test Scout')
  await expect(page.locator('.difficulty')).toHaveCount(0) // no enemies yet
  await page.getByPlaceholder(/Add enemy/).fill('goblin')
  await page.locator('.enemy-menu .link-row').first().click()
  const rating = page.locator('.difficulty')
  await expect(rating.locator('strong')).toHaveText(/^(below )?(Easy|Medium|Hard|Deadly)$/)
  await expect(rating).toContainText('adjusted')
  await expect(rating).toContainText('2014 DMG')
  await page.screenshot({ path: 'test-results/difficulty.png' })
  await app.close()
})

test('a fight saved before the session is loaded later', async () => {
  const { app, page, root } = await launch('dm')
  page.on('dialog', (d) => void d.accept())
  await page.getByRole('button', { name: 'Encounters' }).click()
  for (let i = 0; i < 2; i++) {
    await page.getByPlaceholder(/Add enemy/).fill('goblin')
    await page.locator('.enemy-menu .link-row').first().click()
  }
  const enemies = page.locator('tr.enemy')
  await expect(enemies).toHaveCount(2)
  const health = await enemies.first().locator('.hp strong').innerText()
  await enemies.first().getByPlaceholder('amount').fill('3')
  await enemies.first().getByRole('button', { name: 'Dmg' }).click()
  await expect(enemies.first().locator('.hp strong')).not.toHaveText(health)
  await page.getByRole('button', { name: 'Save fight…' }).click()
  await page.getByLabel('Fight name').fill('Bridge')
  await page.getByLabel('Fight name').press('Enter')
  const file = join(root, 'userdata', 'dm-prep', 'main.json')
  await expect.poll(() => existsSync(file)).toBe(true)
  await page.getByRole('button', { name: 'Clear enemies' }).click()
  await expect(enemies).toHaveCount(0)
  await app.close()

  const again = await relaunch(root)
  again.page.on('dialog', (d) => void d.accept())
  await again.page.getByRole('button', { name: 'Prepared', exact: true }).click() // the DM reopens on Encounters
  const row = again.page.locator('.prepared-list li', { hasText: 'Bridge' })
  await expect(row).toContainText('×2')
  await expect(row).toContainText('Total XP')
  await again.page.screenshot({ path: 'test-results/prepared.png' })
  await row.getByRole('button', { name: 'Load' }).click()
  const loaded = again.page.locator('tr.enemy .hp strong')
  await expect(loaded).toHaveText([health, health])
  await again.page.getByRole('button', { name: 'Settings' }).click()
  await again.page.getByRole('button', { name: 'Back up now' }).click()
  const backups = join(root, 'backups')
  // A start-up backup may already be there, and names only go to the minute: look in every zip. Entry names are stored as plain text.
  await expect.poll(() => readdirSync(backups).some((f) => f.endsWith('.zip') && readFileSync(join(backups, f)).includes('dm-prep/main.json'))).toBe(true)
  await again.app.close()
})

test('a scene starts its page, ambience, music and fight in one click, and skips what is gone', async () => {
  test.setTimeout(90_000)
  const { app, page, root } = await launch('dm', (r) => {
    seedWiki(r)
    writeFileSync(join(r, 'notes', 'Tavern.md'), '# Tavern')
    writeFileSync(join(r, 'audio', 'Ambience', 'test_rain.wav'), silence(20)) // a loop that really plays
  })
  const messages: string[] = []
  page.on('dialog', (d) => { messages.push(d.message()); void d.accept() })
  const barkeep = join(root, 'notes', 'Barkeep.md')
  await treePage(page, 'Barkeep').click() // the DM starts in the wiki
  await page.locator('.wiki-title').getByRole('button', { name: 'Edit' }).click()
  await page.locator('.wiki-editor').fill('typed before the scene')

  // A saved fight, and a scene with all four parts.
  await page.getByRole('button', { name: 'Encounters' }).click()
  for (let i = 0; i < 2; i++) {
    await page.getByPlaceholder(/Add enemy/).fill('goblin')
    await page.locator('.enemy-menu .link-row').first().click()
  }
  await page.getByRole('button', { name: 'Save fight…' }).click()
  await page.getByLabel('Fight name').fill('Bridge')
  await page.getByLabel('Fight name').press('Enter')
  await page.getByRole('button', { name: 'Clear enemies' }).click()
  await expect(page.locator('tr.enemy')).toHaveCount(0)
  await page.getByRole('button', { name: 'Prepared', exact: true }).click()
  await page.getByRole('button', { name: 'New scene…' }).click()
  const editor = page.getByRole('dialog', { name: 'Scene' })
  await editor.getByLabel('Name').fill('Tavern night')
  await editor.getByLabel('Wiki page').selectOption({ label: 'My Notes / Tavern.md' })
  await editor.getByLabel('Music').selectOption({ label: 'Battle: First song' })
  await editor.getByLabel('Test rain').check()
  await editor.getByLabel('Saved fight').selectOption({ label: 'Bridge' })
  await editor.getByRole('button', { name: 'Save' }).click()
  const scene = page.locator('.scene-list li', { hasText: 'Tavern night' })
  await expect(scene).toContainText('Tavern.md')
  await page.screenshot({ path: 'test-results/scene.png' })

  // Start: the wiki shows the page in a new tab, and the rest is running.
  await scene.getByRole('button', { name: 'Start' }).click()
  await expect(wikiTabs(page)).toHaveText([/Barkeep/, /Tavern/])
  await expect(page.locator('.wiki-tab.on')).toContainText('Tavern')
  await expect.poll(() => readFileSync(barkeep, 'utf-8')).toBe('typed before the scene')
  await page.getByRole('button', { name: 'Sound' }).click()
  await page.getByRole('button', { name: 'Ambience' }).click()
  await expect(page.getByRole('button', { name: /Test rain/ })).toContainText('playing')
  await page.getByRole('button', { name: 'Streaming music' }).click()
  await expect(page.locator('.music-now .track-name')).toHaveText('First song')
  await page.getByRole('button', { name: 'Encounters' }).click()
  await page.getByRole('button', { name: 'Fight', exact: true }).click()
  await expect(page.locator('tr.enemy')).toHaveCount(2)
  expect(messages).toEqual(['Remove all enemies and reset the round?']) // Clear enemies; nothing was skipped

  // The page is deleted on disk: the message names it, and the rest starts.
  rmSync(join(root, 'notes', 'Tavern.md'))
  await page.getByRole('button', { name: 'Sound' }).click()
  await page.getByRole('button', { name: 'Stop all sound' }).click()
  await page.getByRole('button', { name: 'Encounters' }).click()
  await page.getByRole('button', { name: 'Prepared', exact: true }).click()
  await scene.getByRole('button', { name: 'Start' }).click()
  await expect.poll(() => messages.find((m) => m.includes('page Tavern.md'))).toBeTruthy()
  expect(messages.some((m) => m.startsWith('Replace the enemies'))).toBe(true) // the fight had enemies, so it asked
  await expect(page.locator('.encounters')).toBeVisible()
  await page.getByRole('button', { name: 'Fight', exact: true }).click()
  await expect(page.locator('tr.enemy')).toHaveCount(2)
  await page.getByRole('button', { name: 'Sound' }).click()
  await page.getByRole('button', { name: 'Ambience' }).click()
  await expect(page.getByRole('button', { name: /Test rain/ })).toContainText('playing')

  // With the wiki popped out the page opens there, text typed in it is saved, and the main window stays on Encounters.
  writeFileSync(join(root, 'notes', 'Tavern.md'), '# Tavern')
  await page.getByRole('button', { name: 'Wiki' }).click()
  const opened = app.waitForEvent('window')
  await page.getByRole('button', { name: 'Pop out' }).click()
  const popup = await opened
  await popup.locator('.wiki-tab', { hasText: 'Barkeep' }).click() // still in edit mode from before
  await popup.locator('.wiki-editor').fill('typed in the pop-out')
  await page.getByRole('button', { name: 'Encounters' }).click()
  await page.getByRole('button', { name: 'Prepared', exact: true }).click()
  await scene.getByRole('button', { name: 'Start' }).click()
  await expect(popup.locator('.wiki-tab.on')).toContainText('Tavern')
  await expect(popup.locator('.wiki-tab')).toHaveCount(3)
  await expect.poll(() => readFileSync(barkeep, 'utf-8')).toBe('typed in the pop-out')
  await expect(page.locator('.encounters')).toBeVisible()
  await app.close()
})

test('a random table is typed, looked up by the number rolled, and kept', async () => {
  const { app, page, root } = await launch('dm')
  page.on('dialog', (d) => void d.accept())
  const prep = join(root, 'userdata', 'dm-prep', 'main.json')
  const tables = () => JSON.parse(readFileSync(prep, 'utf-8')).tables as { name: string; text: string }[]
  const text = page.getByLabel('Table text')
  const add = async (name: string) => {
    await page.getByRole('button', { name: 'New table…' }).click()
    await page.getByLabel('Table name').fill(name)
    await page.getByLabel('Table name').press('Enter')
    await expect(page.locator('.table-text strong')).toHaveText(name)
  }
  await page.getByRole('button', { name: 'Encounters' }).click()
  await page.getByRole('button', { name: 'Tables', exact: true }).click()
  await add('Road')
  await text.fill('Clear sky\nCold drizzle\nThick fog')
  await page.getByLabel('Rolled:').fill('2')
  const hit = page.locator('.table-rows tr.current')
  await expect(hit).toContainText('Cold drizzle')
  await page.getByLabel('Rolled:').fill('13')
  await expect(page.locator('.table-rows')).toContainText('No row for 13')
  await page.getByLabel('Rolled:').fill('2')
  await hit.getByRole('button', { name: 'Set as weather' }).click()
  const campaign = join(root, 'characters', 'campaign.json')
  await expect.poll(() => existsSync(campaign) && JSON.parse(readFileSync(campaign, 'utf-8')).weather).toBe('Cold drizzle')
  await page.screenshot({ path: 'test-results/tables.png' })

  // Text still waiting to be saved survives switching table, sub-tab and screen.
  await add('Loot')
  await text.fill('Buttons')
  await page.locator('.table-list').getByRole('button', { name: 'Road' }).click()
  await expect.poll(() => tables()[1].text).toBe('Buttons')
  await text.fill('Clear sky\nCold drizzle')
  await page.getByRole('button', { name: 'Fight', exact: true }).click()
  await page.getByRole('button', { name: 'Tables', exact: true }).click()
  await expect(text).toHaveValue('Clear sky\nCold drizzle')
  await text.fill('Clear sky')
  await page.getByRole('button', { name: 'Wiki' }).click()
  await page.getByRole('button', { name: 'Encounters' }).click()
  await expect(text).toHaveValue('Clear sky')
  await page.locator('.table-list').getByRole('button', { name: 'Loot' }).click()
  await page.getByRole('button', { name: 'Rename…' }).click()
  await page.getByLabel('Table name').fill('Pockets')
  await page.getByLabel('Table name').press('Enter')
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.locator('.table-list')).not.toContainText('Pockets')

  // And closing the app straight after typing, with the box still focused.
  await text.fill('Clear sky\nCold drizzle\nThick fog\nHail')
  await app.close()
  expect(tables().map((t) => [t.name, t.text])).toEqual([['Road', 'Clear sky\nCold drizzle\nThick fog\nHail']])
  const again = await relaunch(root)
  await expect(again.page.getByLabel('Table text')).toHaveValue(/Hail$/) // the DM reopens on Tables
  await again.app.close()
})

test('legendary and recharge abilities are tracked through the turns', async () => {
  const zapper = {
    id: 'monster.test-zapper.user', name: 'Test Zapper', size: 'Large', creatureType: 'Construct', ac: 14, hp: { average: 30, dice: '4d10' }, cr: '3', xp: 700,
    sections: { actions: [{ name: 'Zap (Recharge 5–6)', text: 'Made up.' }], legendaryActions: [{ name: '', text: 'Legendary Action Uses: 2. Made up.' }] }
  }
  const scout = { schemaVersion: 1, id: 'e2euses', name: 'Test Scout', manualValues: { classes: [{ name: 'Ranger', subclass: '', level: 3, hitDie: 10 }], maxHp: 25 } }
  const { app, page } = await launch('dm', (r) => {
    writeFileSync(join(r, 'content', 'monsters.json'), JSON.stringify([zapper]))
    writeFileSync(join(r, 'characters', 'test-scout-e2euses.json'), JSON.stringify(scout))
  })
  await page.getByRole('button', { name: 'Encounters' }).click()
  await expect(page.locator('tr.pc')).toContainText('Test Scout')
  await page.getByPlaceholder(/Add enemy/).fill('test zapper')
  await page.locator('.enemy-menu .link-row').first().click()
  const enemy = page.locator('tr.enemy')
  await enemy.getByPlaceholder('Init').fill('20')
  await page.locator('tr.pc').getByPlaceholder('Init').fill('10')
  await expect(enemy).toHaveClass(/current/)
  const spend = enemy.getByRole('button', { name: 'Spend Legendary' })
  const back = enemy.getByRole('button', { name: 'Return Legendary' })
  await spend.first().click()
  await spend.first().click()
  await expect(back).toHaveCount(2)
  const next = page.getByRole('button', { name: 'Next turn' })
  await next.click()
  await expect(back).toHaveCount(2) // not yet its turn
  await next.click()
  await expect(spend).toHaveCount(2)
  await enemy.getByRole('button', { name: 'Zap: ready' }).click()
  const due = enemy.getByText('roll d6: recharges on 5–6')
  await expect(due).toBeVisible()
  await next.click()
  await expect(due).toHaveCount(0)
  await next.click()
  await expect(due).toBeVisible()
  await page.screenshot({ path: 'test-results/uses.png' })
  await enemy.getByRole('button', { name: 'Recharged' }).click()
  await expect(due).toHaveCount(0)
  await expect(enemy.getByRole('button', { name: 'Zap: ready' })).toBeVisible()
  await app.close()
})

test('the DM sets a calendar and weather, and a player sharing the folder sees them', async () => {
  const { app, page, root } = await launch('dm')
  const file = join(root, 'characters', 'campaign.json')
  const stored = () => JSON.parse(readFileSync(file, 'utf-8'))
  await page.getByRole('button', { name: 'DM view' }).click()
  const view = page.locator('.party-view')

  // A half-synced file is never written over.
  writeFileSync(file, '{"gameMinutes": 99')
  await view.getByRole('button', { name: 'Advance' }).click()
  await expect(view.locator('.error')).toContainText('cannot be read')
  expect(readFileSync(file, 'utf-8')).toBe('{"gameMinutes": 99')
  rmSync(file)

  await view.getByRole('button', { name: 'Calendar…' }).click()
  await view.getByLabel(/^Months/).fill('Frost 30\nThaw 28')
  await view.getByRole('button', { name: 'Save calendar' }).click()
  await expect(view.locator('strong').first()).toHaveText('1 Frost 1, 00:00 (Day 1)')
  await view.getByLabel('Weather', { exact: true }).fill('Light rain')
  await view.getByRole('button', { name: 'Save weather' }).click()
  await expect(view.locator('.campaign-weather')).toHaveText('Light rain')
  await view.locator('.num-input').first().fill('1440')
  await view.getByRole('button', { name: 'Advance' }).click()
  await expect(view.locator('strong').first()).toHaveText('2 Frost 1, 00:00 (Day 2)')
  await expect(view.locator('.campaign-weather')).toHaveText('Light rain')
  await page.screenshot({ path: 'test-results/calendar.png' })
  expect(stored()).toEqual({ gameMinutes: 1440, weather: 'Light rain', calendar: { months: [{ name: 'Frost', days: 30 }, { name: 'Thaw', days: 28 }], year: 1, month: 0, day: 1 } })
  await app.close()

  const player = await launch('player', (r) => cpSync(file, join(r, 'characters', 'campaign.json')))
  await player.page.getByRole('tab', { name: /Features/ }).click()
  const clock = player.page.locator('.play-controls', { hasText: 'Game time' })
  await expect(clock.locator('strong')).toHaveText('2 Frost 1, 00:00 (Day 2)')
  await expect(clock.locator('.campaign-weather')).toHaveText('Light rain')
  await player.app.close()
})

test('a book monster is copied, changed and fought', async () => {
  const brute = {
    id: 'monster.test-brute.user', kind: 'monster', name: 'Test Brute', size: 'Large', creatureType: 'Giant', ac: 13, hp: { average: 20, dice: '3d10' }, cr: '2', xp: 450, gear: 'Made up club',
    source: { book: 'user', ruleset: '2024', page: null, flags: [] }, sections: { actions: [{ name: 'Smash', text: 'Made up.' }] }
  }
  const { app, page, root } = await launch('dm', (r) => writeFileSync(join(r, 'content', 'monsters.json'), JSON.stringify([brute])))
  await page.getByRole('button', { name: 'Encounters' }).click() // already open, so the new monster has to arrive
  await page.getByRole('button', { name: 'Content editor' }).click()
  const editor = page.locator('.content-editor')
  await editor.locator('header select').selectOption('monster')
  await editor.getByPlaceholder('Search…').fill('test brute')
  await editor.locator('.editor-items .link-row').first().click()
  await editor.getByRole('button', { name: 'Copy as new' }).click()
  await editor.getByLabel('Name', { exact: true }).fill('Test Colossus')
  await editor.getByLabel('HP average').fill('77')
  await editor.getByLabel('STR score').fill('18')
  await editor.getByLabel('Legendary uses', { exact: true }).fill('2')
  await editor.getByLabel('Actions name 1').fill('Smash (Recharge 5–6)')
  // Text that is no number changes nothing: the old number comes back when the box is left.
  for (const [label, before] of [['Legendary uses', '2'], ['STR save', '4'], ['HP average', '77']]) {
    const box = editor.getByLabel(label, { exact: true })
    await box.fill('')
    await box.pressSequentially('1e')
    await box.press('Tab')
    await expect(box).toHaveValue(before)
  }
  await page.screenshot({ path: 'test-results/monster-form.png' })
  await editor.getByRole('button', { name: 'Save' }).click()
  await expect(editor.getByText('Saved.')).toBeVisible()
  await editor.getByRole('button', { name: 'Close' }).click()
  const saved = JSON.parse(readFileSync(join(root, 'content', 'monsters.json'), 'utf-8'))
  expect(saved[0]).toEqual(brute) // the original is untouched
  expect(saved[1]).toMatchObject({ id: 'monster.test-colossus.user', gear: 'Made up club', hp: { average: 77, dice: '3d10' }, abilities: { str: { score: 18, mod: 4, save: 4 } } })
  await page.getByPlaceholder(/Add enemy/).fill('test colossus')
  const found = page.locator('.enemy-menu .link-row').first()
  await expect(found.locator('.chip', { hasText: 'homebrew' })).toBeVisible()
  await expect(found).toContainText('HP 77')
  await found.click()
  const enemy = page.locator('tr.enemy')
  await expect(enemy.locator('.hp')).toContainText('77/77')
  await expect(enemy.getByRole('button', { name: 'Spend Legendary' })).toHaveCount(2)
  await expect(enemy.getByRole('button', { name: 'Smash: ready' })).toBeVisible()
  await app.close()
})

test('a session recap page is created in the wiki', async () => {
  const { app, page, root } = await launch('dm')
  await page.getByRole('button', { name: 'New session recap' }).click() // the DM starts in the wiki
  await expect(page.locator('textarea').first()).toContainText('Session 1')
  await expect.poll(() => existsSync(join(root, 'notes', 'Sessions')) && readdirSync(join(root, 'notes', 'Sessions')).length).toBe(1)
  await app.close()
})

test('a failed backup is shown in Settings', async () => {
  const { app, page } = await launch('player', (r) => { rmSync(join(r, 'backups'), { recursive: true }); writeFileSync(join(r, 'backups'), 'a file, not a folder') })
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(page.locator('.backup-error')).toContainText('The last backup failed') // the one tried when the app opened
  await app.close()
})

test('Back up now writes a zip to the backup folder', async () => {
  const { app, page, root } = await launch('player')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Back up now' }).click()
  await expect.poll(() => readdirSync(join(root, 'backups')).filter((f) => f.endsWith('.zip')).length).toBe(1)
  await app.close()
})

test('a map picture is imported by the file dialog and served by hash name only', async () => {
  const { app, page, root } = await launch('dm')
  const picked = join(root, 'my secret folder', 'cave map.png')
  mkdirSync(join(root, 'my secret folder'))
  // A solid-colour picture, made here, picked in a replaced file dialog.
  writeFileSync(picked, Buffer.from(await app.evaluate(({ nativeImage }) => [...nativeImage.createFromBitmap(Buffer.alloc(40 * 30 * 4, 200), { width: 40, height: 30 }).toPNG()])))
  await app.evaluate(({ dialog }, picked) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [picked] })) as never
  }, picked)
  const ref = await page.evaluate(() => window.api.importMapImage())
  expect(Object.keys(ref ?? {}).sort()).toEqual(['height', 'id', 'width']) // never the DM's path
  const { id } = ref as { id: string }
  expect(ref).toEqual({ id: expect.stringMatching(/^[0-9a-f]{64}\.png$/), width: 40, height: 30 })
  expect(readdirSync(join(root, 'userdata', 'map-images', 'main'))).toEqual([id])
  // The page can show it.
  const size = await page.evaluate(async (id) => {
    const img = new Image()
    img.src = `map-image://img/${id}`
    await img.decode()
    return [img.naturalWidth, img.naturalHeight]
  }, id)
  expect(size).toEqual([40, 30])
  // Anything but a hash name in the active campaign's folder is refused.
  symlinkSync(join(root, 'userdata'), join(root, 'userdata', 'map-images', 'main', `${'b'.repeat(64)}.png`), 'junction') // a link is not followed
  const status = (path: string) => app.evaluate(async ({ net }, path) => (await net.fetch(`map-image://${path}`)).status, path)
  expect(await status(`img/${id}`)).toBe(200)
  expect(await status(`other/${id}`)).toBe(403)
  for (const bad of ['img/..%2Fsettings.json', 'img/..%5C..%5Csettings.json', 'img/%2E%2E/settings.json', 'img/C%3A%5Cx.png', `img/${id.toUpperCase()}`, `img/a%2F${id}`, 'img/x.png']) {
    expect(await status(bad)).toBe(403)
  }
  expect(await status(`img/${'c'.repeat(64)}.png`)).toBe(404)
  expect(await status(`img/${'b'.repeat(64)}.png`)).toBe(404)
  // A cancelled dialog gives null; a file of another kind is refused with a reason.
  await app.evaluate(({ dialog }) => { dialog.showOpenDialog = (async () => ({ canceled: true, filePaths: [] })) as never })
  expect(await page.evaluate(() => window.api.importMapImage())).toBeNull()
  writeFileSync(picked, 'not a picture')
  await app.evaluate(({ dialog }, picked) => { dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [picked] })) as never }, picked)
  expect(await page.evaluate(() => window.api.importMapImage())).toEqual({ error: 'Only PNG, JPEG and WebP pictures can be used.' })
  // A backup copies the picture beside the zips.
  await page.evaluate(() => window.api.runBackup())
  expect(readdirSync(join(root, 'backups', 'map-images', 'main'))).toEqual([id])
  await app.close()
})

// Opens Encounters > Player screen and the screen window; one monitor is enough.
async function openScreen(app: ElectronApplication, page: Page): Promise<Page> {
  if (!(await page.locator('.encounters').isVisible())) await page.getByRole('button', { name: 'Encounters' }).click() // the button toggles
  await page.getByRole('button', { name: 'Player screen', exact: true }).click()
  const opened = app.waitForEvent('window')
  await page.getByRole('button', { name: 'Open the screen' }).click()
  const screen = await opened
  await screen.waitForLoadState()
  await expect(page.getByRole('button', { name: 'Close the screen' })).toBeVisible()
  return screen
}

async function newHandout(page: Page, title: string, text: string) {
  await page.getByRole('button', { name: 'New handout…' }).click()
  await page.getByLabel('Handout title').fill(title)
  await page.getByLabel('Handout title').press('Enter')
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue(title)
  if (text) await page.getByLabel('Handout text').fill(text)
}

test('the DM opens the player screen on one monitor and it shows only what is chosen', async () => {
  const rogue = { schemaVersion: 1, id: 'e2escreen', name: 'Test Rogue', manualValues: { classes: [{ name: 'Rogue', subclass: '', level: 2, hitDie: 8 }], maxHp: 15 } }
  const goblin = { id: 'monster.test-goblin.user', name: 'Test Goblin', size: 'Small', creatureType: 'Fey', ac: 12, hp: { average: 7, dice: '2d6' }, cr: '1/4', xp: 50, sections: {} }
  const { app, page, root } = await launch('dm', (r) => {
    writeFileSync(join(r, 'characters', 'test-rogue-e2escr.json'), JSON.stringify(rogue))
    writeFileSync(join(r, 'content', 'monsters.json'), JSON.stringify([goblin]))
  })
  page.on('dialog', (d) => void d.accept())
  await page.getByRole('button', { name: 'Encounters' }).click()
  await page.getByRole('button', { name: 'Fight', exact: true }).click()
  await expect(page.locator('tr.pc')).toContainText('Test Rogue')
  await page.getByPlaceholder(/Add enemy/).fill('test goblin')
  await page.locator('.enemy-menu .link-row').first().click()
  await page.locator('tr.pc').getByPlaceholder('Init').fill('15')
  await page.locator('tr.enemy').getByPlaceholder('Init').fill('10')

  const screen = await openScreen(app, page)
  expect(await screen.evaluate(() => typeof (window as any).api)).toBe('undefined')
  expect(await screen.evaluate(() => typeof (window as any).screenApi)).toBe('object')
  // Double-click switches full screen both ways, whichever way it opened (full screen on a second monitor).
  const win = (f: 'isFullScreen' | 'isVisible') => app.evaluate(({ BrowserWindow }, f) => BrowserWindow.getAllWindows().find((w) => w.getTitle() === 'Player screen')![f](), f)
  await expect.poll(() => win('isVisible')).toBe(true)
  const startedFull = await win('isFullScreen')
  await screen.locator('.screen').dblclick()
  await expect.poll(() => win('isFullScreen')).toBe(!startedFull)
  await screen.locator('.screen').dblclick()
  await expect.poll(() => win('isFullScreen')).toBe(startedFull)
  const order = screen.locator('.screen-initiative li')
  await expect(order).toHaveCount(0)
  await page.getByLabel('Initiative', { exact: true }).check()
  await expect(order).toHaveText(['Test Rogue', 'Enemy'])
  await page.getByLabel('Enemy names', { exact: true }).check()
  await expect(order).toHaveText(['Test Rogue', 'Test Goblin'])

  await newHandout(page, 'Test letter', 'Meet at dawn')
  await page.getByRole('button', { name: 'Show', exact: true }).click()
  await expect(screen.locator('.handout h1')).toHaveText('Test letter')
  await expect(screen.locator('.handout-text')).toHaveText('Meet at dawn')
  // A handout that is not shown never reaches the screen.
  await newHandout(page, 'Test secret', 'SECRET-SENTINEL')
  await page.getByLabel('Title', { exact: true }).click() // leaves the text box, so it is saved
  const prep = join(root, 'userdata', 'dm-prep', 'main.json')
  await expect.poll(() => readFileSync(prep, 'utf-8').includes('SECRET-SENTINEL')).toBe(true)
  await page.getByLabel('Initiative', { exact: true }).uncheck() // one more view sent after the save
  await expect(order).toHaveCount(0)
  expect(await screen.content()).not.toContain('SECRET-SENTINEL')
  await expect(screen.locator('.handout h1')).toHaveText('Test letter')
  await page.screenshot({ path: 'test-results/screen-tab.png' })
  await screen.screenshot({ path: 'test-results/player-screen.png' })
  await page.getByLabel('Show', { exact: true }).selectOption('Nothing')
  await expect(screen.locator('.screen-main')).toBeEmpty()
  expect(await screen.content()).not.toContain('Meet at dawn')

  // Closing the screen window turns the button back; closing the main window closes the screen and the app.
  await screen.close()
  await expect(page.getByRole('button', { name: 'Open the screen' })).toBeVisible()
  const again = app.waitForEvent('window')
  await page.getByRole('button', { name: 'Open the screen' }).click()
  await again
  await expect(page.getByRole('button', { name: 'Close the screen' })).toBeVisible()
  const exited = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('index.html'))?.close())
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length).catch(() => 0)).toBe(0)
  await exited
})

test('a handout picture is copied into the app\'s folder and a bad file is refused', async () => {
  const { app, page, root } = await launch('dm')
  const screen = await openScreen(app, page)
  const picked = join(root, 'handout.png')
  writeFileSync(picked, Buffer.from(await app.evaluate(({ nativeImage }) => [...nativeImage.createFromBitmap(Buffer.alloc(64 * 64 * 4, 120), { width: 64, height: 64 }).toPNG()])))
  const pick = (file: string) => app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as never }, file)
  await pick(picked)
  await newHandout(page, 'Test map note', '')
  await page.getByRole('button', { name: 'Picture…' }).click()
  const folder = join(root, 'userdata', 'map-images', 'main')
  await expect.poll(() => existsSync(folder) && readdirSync(folder)).toEqual([expect.stringMatching(/^[0-9a-f]{64}\.png$/)])
  await expect(page.getByRole('img', { name: 'Handout picture' })).toBeVisible()
  await page.getByRole('button', { name: 'Show', exact: true }).click()
  await expect(screen.locator('.handout img')).toHaveAttribute('src', /^map-image:\/\/img\/[0-9a-f]{64}\.png$/)
  await expect.poll(() => screen.locator('.handout img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(64)
  // A text file with a picture's name is refused, and nothing is copied.
  const fake = join(root, 'fake.png')
  writeFileSync(fake, 'just some text')
  await pick(fake)
  await page.getByRole('button', { name: 'Picture…' }).click()
  await expect(page.getByRole('alert')).toHaveText('Only PNG, JPEG and WebP pictures can be used.')
  expect(readdirSync(folder)).toHaveLength(1)
  // The screen page cannot reach anything but a stored picture.
  const status = await screen.evaluate(() => fetch('map-image://img/..%2Fsettings.json').then((r) => r.status, () => 'failed'))
  expect(status).not.toBe(200)
  await app.close()
})

// Battle map helpers: a test-made PNG, the Maps sub-tab, and the pixel under a grid cell.
function crc32(buf: Buffer): number {
  let c = ~0
  for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)) }
  return ~c >>> 0
}
// A one-bit greyscale PNG of one flat colour; all-zero rows deflate to almost nothing.
function bigPng(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head.set([1, 0, 0, 0, 0], 8) // 1 bit, greyscale
  const raw = Buffer.alloc((Math.ceil(width / 8) + 1) * height)
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
const pickFile = (app: ElectronApplication, file: string) => app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as never }, file)
const mapRogue = { schemaVersion: 1, id: 'e2emaprogue', name: 'Test Rogue', manualValues: { classes: [{ name: 'Rogue', subclass: '', level: 2, hitDie: 8 }], maxHp: 15 } }
const seedRogue = (r: string) => writeFileSync(join(r, 'characters', 'test-rogue-e2emap.json'), JSON.stringify(mapRogue))
async function openMaps(page: Page) {
  if (!(await page.locator('.encounters').isVisible())) await page.getByRole('button', { name: 'Encounters' }).click()
  await page.getByRole('button', { name: 'Maps', exact: true }).click()
}
async function newMap(app: ElectronApplication, page: Page, root: string, name: string) {
  const file = join(root, 'cellar.png')
  writeFileSync(file, Buffer.from(await app.evaluate(({ nativeImage }) => [...nativeImage.createFromBitmap(Buffer.alloc(1000 * 600 * 4, 90), { width: 1000, height: 600 }).toPNG()])))
  await pickFile(app, file)
  await openMaps(page)
  await page.getByRole('button', { name: 'New map…' }).click()
  await page.getByLabel('Map name').fill(name)
  await page.getByLabel('Map name').press('Enter')
  await expect(page.locator('.maps-list .link-row', { hasText: name })).toBeVisible()
}
// The screen pixel at the middle of a cell of the 1000 x 600 map with 20 px cells (or another size).
async function cellAt(page: Page, col: number, row: number, size = 20) {
  const box = (await page.locator('.map-overlay').boundingBox())!
  return { x: box.x + ((col + 0.5) * size * box.width) / 1000, y: box.y + ((row + 0.5) * size * box.height) / 600 }
}
async function dragCells(page: Page, from: [number, number], to: [number, number], size = 20) {
  const a = await cellAt(page, ...from, size)
  const b = await cellAt(page, ...to, size)
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 3 })
  await page.mouse.move(b.x, b.y, { steps: 3 })
  await page.mouse.up()
}
const prepOf = (root: string) => JSON.parse(readFileSync(join(root, 'userdata', 'dm-prep', 'main.json'), 'utf-8'))

test('the DM makes a battle map, reveals part and shows it with tokens', async () => {
  const { app, page, root } = await launch('dm', seedRogue)
  await newMap(app, page, root, 'Test cellar')
  await expect(page.getByLabel('Cell size')).toHaveValue('20')
  await expect(page.locator('.grid-count')).toHaveText('50 × 30 cells')
  await expect(async () => {
    await page.getByRole('button', { name: 'Add party' }).click()
    await expect(page.locator('.token-list .link-row', { hasText: 'Test Rogue' })).toBeVisible({ timeout: 500 })
  }).toPass()
  await page.getByRole('button', { name: 'Add token' }).click()
  await page.getByLabel('Label', { exact: true }).fill('Test crate')
  await page.getByLabel('Hidden').check() // leaves the label box, so it is saved
  await expect(page.locator('.token-list .link-row', { hasText: 'Test crate' })).toContainText('hidden')
  await expect(page.locator('.map-hidden-token')).toHaveCount(1)
  await page.getByRole('button', { name: 'Reveal', exact: true }).click()
  await dragCells(page, [0, 0], [0, 0])

  const screen = await openScreen(app, page)
  await page.getByRole('button', { name: 'Maps', exact: true }).click()
  await page.getByRole('button', { name: 'Show on screen' }).click()
  await expect(screen.locator('.map-token')).toHaveCount(1)
  await expect(screen.locator('.map-token')).toHaveText('Test Rogue')
  const html = await screen.content()
  expect(html).not.toContain('Test crate')
  expect(html).not.toContain('Test cellar')
  const saved = prepOf(root).maps[0]
  expect(saved.tokens.find((t: { label: string }) => t.label === 'Test Rogue').owner).toBe('e2emaprogue')
  await page.screenshot({ path: 'test-results/battle-map.png' })
  await app.close()
})

test('the DM measures and places a cone that the screen shows', async () => {
  const { app, page, root } = await launch('dm')
  await newMap(app, page, root, 'Test cellar')
  const screen = await openScreen(app, page)
  await page.getByRole('button', { name: 'Maps', exact: true }).click()
  await page.getByRole('button', { name: 'Show on screen' }).click()
  page.once('dialog', (d) => void d.accept())
  await page.getByRole('button', { name: 'Reveal all' }).click()
  await page.getByRole('button', { name: 'Measure', exact: true }).click()
  await dragCells(page, [2, 2], [5, 6])
  await expect(page.locator('.map-measure')).toHaveText('20 ft')
  expect(JSON.stringify(prepOf(root))).not.toContain('measure')
  await page.getByRole('button', { name: 'Template', exact: true }).click()
  await page.getByLabel('Shape').selectOption('cone')
  await page.getByLabel('Size (ft)').fill('15')
  // the origin is the corner between cells, aimed east
  const a = await cellAt(page, 4, 4)
  const b = await cellAt(page, 8, 4)
  await page.mouse.move(a.x + (await page.locator('.map-overlay').boundingBox())!.width / 100, a.y + (await page.locator('.map-overlay').boundingBox())!.height / 60)
  await page.mouse.down()
  await page.mouse.move(b.x, a.y + (await page.locator('.map-overlay').boundingBox())!.height / 60, { steps: 4 })
  await expect(page.locator('.map-template-hl')).toHaveCount(4)
  await page.mouse.up()
  await expect(page.locator('.template-row')).toContainText('Cone, 15 ft')
  await expect(page.locator('.map-overlay .map-template-cell, .map-layers .map-template-cell')).toHaveCount(4)
  await expect(screen.locator('.map-template-cell')).toHaveCount(4)
  await page.getByLabel('Shown on screen').click()
  await expect(screen.locator('.map-template-cell')).toHaveCount(0)
  await page.getByLabel('Shown on screen').click()
  await expect(screen.locator('.map-template-cell')).toHaveCount(4)
  await page.getByLabel('Shown on screen').click()
  await expect.poll(() => prepOf(root).maps[0].templates[0]?.shown).toBe(false)
  await app.close()
  const again = await relaunch(root)
  await expect(again.page.locator('.template-row')).toContainText('Cone, 15 ft')
  await again.app.close()
})

test('map edits survive switching screens and a restart', async () => {
  const { app, page, root } = await launch('dm', seedRogue)
  await newMap(app, page, root, 'Test cellar')
  await expect(async () => {
    await page.getByRole('button', { name: 'Add party' }).click()
    await expect(page.locator('.map-token', { hasText: 'Test Rogue' })).toBeVisible({ timeout: 500 })
  }).toPass()
  page.once('dialog', (d) => void d.accept())
  await page.getByRole('button', { name: 'Reveal all' }).click()
  await dragCells(page, [0, 0], [2, 0]) // Move is the tool; the Rogue goes two cells right
  await page.getByRole('button', { name: 'Wiki' }).click()
  await page.getByRole('button', { name: 'Encounters' }).click() // the sub-tab is remembered
  await expect(page.locator('.maps-tab')).toBeVisible()
  await expect(page.locator('.map-token', { hasText: 'Test Rogue' })).toHaveCSS('left', '40px')
  await page.getByRole('button', { name: 'Hide all' }).click()
  await app.close() // at once: the change must already be on disk
  const saved = prepOf(root).maps[0]
  expect(saved.fog.cells).toBe('')
  expect(saved.tokens[0]).toMatchObject({ label: 'Test Rogue', col: 2, row: 0 })
  const again = await relaunch(root)
  await expect(again.page.locator('.maps-tab')).toBeVisible() // the app reopens on Encounters, and on Maps
  await expect(again.page.locator('.maps-tab')).toBeVisible()
  await expect(again.page.locator('.map-token', { hasText: 'Test Rogue' })).toHaveCSS('left', '40px')
  await again.page.screenshot({ path: 'test-results/battle-map-restart.png' })
  expect(prepOf(root).maps[0].fog.cells).toBe('')
  await again.app.close()
})

test('world map pins open wiki pages and only revealed pins reach the screen', async () => {
  const { app, page, root } = await launch('dm', (r) => { mkdirSync(join(r, 'notes', 'Places'), { recursive: true }); writeFileSync(join(r, 'notes', 'Places', 'Test Harbour.md'), '# Test Harbour') })
  await newMap(app, page, root, 'Test world')
  await page.getByLabel('Fog', { exact: true }).click() // saved a moment later, so uncheck() would complain
  await page.getByLabel('Show grid').click()
  await expect(page.getByLabel('Fog', { exact: true })).not.toBeChecked()
  await expect(page.getByLabel('Show grid')).not.toBeChecked()
  await page.getByRole('button', { name: 'Pin', exact: true }).click()
  const at = async (fx: number, fy: number) => {
    const box = (await page.locator('.map-overlay').boundingBox())!
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy)
  }
  await at(0.3, 0.5)
  await page.getByLabel('Label', { exact: true }).fill('Test Harbour')
  await page.getByLabel('Page').selectOption('notes/Places/Test Harbour.md')
  await page.getByLabel('Revealed').click()
  await at(0.7, 0.5)
  await page.getByLabel('Label', { exact: true }).fill('SECRET-SENTINEL')
  await page.getByLabel('Label', { exact: true }).blur()
  await expect.poll(() => prepOf(root).maps[0].pins.map((p: { label: string }) => p.label)).toEqual(['Test Harbour', 'SECRET-SENTINEL'])
  expect(prepOf(root).maps[0].pins.map((p: { revealed: boolean }) => p.revealed)).toEqual([true, false])
  const screen = await openScreen(app, page)
  await page.getByRole('button', { name: 'Maps', exact: true }).click()
  await page.getByRole('button', { name: 'Show on screen' }).click()
  await expect(screen.locator('.map-pin')).toHaveText(['Test Harbour'])
  const html = await screen.content()
  expect(html).not.toContain('SECRET-SENTINEL')
  expect(html).not.toContain('Places/')
  // Move tool: a click opens the page in a new wiki tab; a drag moves the pin instead.
  await page.getByRole('button', { name: 'Move', exact: true }).click()
  const pin = (await page.locator('.map-pin', { hasText: 'Test Harbour' }).boundingBox())!
  const harbour = join(root, 'notes', 'Places', 'Test Harbour.md')
  rmSync(harbour)
  await page.mouse.click(pin.x + pin.width / 2, pin.y + pin.height / 2)
  await expect(page.getByRole('alert')).toContainText('Page not found')
  await expect(page.locator('.wiki')).toBeHidden()
  writeFileSync(harbour, '# Test Harbour')
  await page.mouse.click(pin.x + pin.width / 2, pin.y + pin.height / 2)
  await expect(page.locator('.wiki')).toBeVisible()
  await expect(wikiTabs(page).filter({ hasText: 'Test Harbour' })).toHaveCount(1)
  await app.close()
  const again = await relaunch(root)
  const saved = prepOf(root).maps[0].pins
  expect(saved.map((p: { label: string; page: unknown }) => [p.label, p.page])).toEqual([['Test Harbour', { area: 'notes', path: 'Places/Test Harbour.md' }], ['SECRET-SENTINEL', null]])
  await again.app.close()
})

test('a large map does not freeze the app', async () => {
  const { app, page, root } = await launch('dm')
  const big = join(root, 'big.png')
  writeFileSync(big, bigPng(9000, 5000))
  const wide = join(root, 'wide.png')
  writeFileSync(wide, bigPng(10001, 10))
  await openMaps(page)
  await page.evaluate(() => {
    const w = window as unknown as { longest: number }
    w.longest = 0
    new PerformanceObserver((l) => { for (const e of l.getEntries()) w.longest = Math.max(w.longest, e.duration) }).observe({ type: 'longtask', buffered: true })
  })
  await pickFile(app, big)
  await page.getByRole('button', { name: 'New map…' }).click()
  await page.getByLabel('Map name').fill('Test huge')
  await page.getByLabel('Map name').press('Enter')
  const img = page.locator('.map-layers img')
  await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth), { timeout: 30000 }).toBe(9000)
  expect(await page.evaluate(() => (window as unknown as { longest: number }).longest)).toBeLessThan(1000)
  await pickFile(app, wide)
  await page.getByRole('button', { name: 'New map…' }).click()
  await expect(page.getByRole('alert')).toContainText('wider or taller than 10,000 pixels')
  await expect(page.getByLabel('Map name')).toHaveCount(0)
  await app.close()
})

test('changing the grid asks before clearing the fog', async () => {
  const { app, page, root } = await launch('dm')
  await newMap(app, page, root, 'Test cellar')
  await page.getByRole('button', { name: 'Reveal', exact: true }).click()
  await dragCells(page, [2, 2], [5, 4])
  await expect.poll(() => prepOf(root).maps?.[0]?.fog.cells).not.toBe('')
  const before = prepOf(root).maps[0].fog.cells
  const asked: string[] = []
  page.once('dialog', (d) => { asked.push(d.message()); void d.accept() })
  await page.getByLabel('Cell size').fill('25')
  await page.getByLabel('Cell size').press('Enter')
  expect(asked).toEqual(['Changing the grid clears the fog. Go on?'])
  await expect.poll(() => prepOf(root).maps[0].grid.size).toBe(25)
  expect(prepOf(root).maps[0].fog.cells).toBe('')
  // Saying no leaves the grid and the fog as they were.
  await dragCells(page, [1, 1], [3, 2], 25)
  await expect.poll(() => prepOf(root).maps[0].fog.cells).not.toBe('')
  const kept = prepOf(root).maps[0].fog.cells
  expect(kept).not.toBe(before)
  page.once('dialog', (d) => void d.dismiss())
  await page.getByLabel('Cell size').fill('30')
  await page.getByLabel('Cell size').press('Enter')
  await expect(page.getByLabel('Cell size')).toHaveValue('25')
  expect(prepOf(root).maps[0].grid.size).toBe(25)
  expect(prepOf(root).maps[0].fog.cells).toBe(kept)
  // A size that is refused says why and changes nothing.
  await page.getByLabel('Cell size').fill('4')
  await page.getByLabel('Cell size').press('Enter')
  await expect(page.getByRole('alert')).toContainText('from 8 to 1000')
  await app.close()
})

test('the wiki pops out into its own window', async () => {
  const { app, page } = await launch('dm')
  const opened = app.waitForEvent('window')
  await page.getByRole('button', { name: 'Pop out' }).click()
  const popup = await opened
  await expect(popup.getByRole('button', { name: 'New session recap' })).toBeVisible()
  await app.close()
})

test('the DM opens straight into the wiki, and then into the screen they left', async () => {
  const { app, page, root } = await launch('dm')
  await expect(page.locator('.picker-backdrop')).toHaveCount(0)
  await expect(page.locator('.wiki')).toBeVisible()
  await page.getByRole('button', { name: 'Encounters' }).click()
  await expect(page.locator('.encounters')).toBeVisible()
  await app.close()
  // second launch with the same profile
  const again = await electron.launch({ args: ['.', `--user-data-dir=${join(root, 'userdata')}`], cwd: process.cwd(), env: ENV })
  const page2 = await again.firstWindow()
  await expect(page2.locator('.encounters')).toBeVisible()
  await again.close()
})

// A 1x1 transparent PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')

test('an image is found by its file name anywhere in the folder, like Obsidian', async () => {
  const { app, page } = await launch('dm', (root) => {
    mkdirSync(join(root, 'notes', '99_Assets'), { recursive: true })
    writeFileSync(join(root, 'notes', '99_Assets', 'Burgomasters Mansion.png'), PNG)
    writeFileSync(join(root, 'notes', 'Mansion.md'), ['# Mansion', '', '![[Burgomasters Mansion.png]]', ''].join(String.fromCharCode(10)))
  })
  await page.locator('.wiki-tree').getByText('Mansion', { exact: true }).click()
  const image = page.locator('.wiki img').first()
  await expect(image).toBeVisible()
  await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
  await app.close()
})

test('a second campaign has its own settings, and the old settings file is kept as the first', async () => {
  const { app, page, root } = await launch('dm')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByPlaceholder('Name', { exact: true }).fill('Second campaign')
  await page.getByRole('button', { name: 'New campaign' }).click()
  await page.waitForSelector('.campaign-select') // the window reloads; two campaigns now show a switcher
  await expect(page.locator('.campaign-select option')).toHaveCount(2)
  const stored = JSON.parse(readFileSync(join(root, 'userdata', 'settings.json'), 'utf-8'))
  expect(Object.keys(stored.campaigns)).toHaveLength(2)
  expect(Object.values<any>(stored.campaigns)[0].notesFolder).toBe(join(root, 'notes'))
  await app.close()
})

test('a colour theme can be chosen', async () => {
  const { app, page } = await launch('player')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.locator('select').filter({ hasText: 'Midnight' }).selectOption('midnight')
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--page'))).toBe('#161b22')
  await app.close()
})

// Needs the internet: streams a real YouTube video through the app and uses the seek bar.
test('YouTube music plays, and the bar can jump forward', async () => {
  test.setTimeout(90_000)
  const { app, page } = await launch('dm')
  await page.getByRole('button', { name: 'Sound' }).click()
  await page.getByRole('button', { name: 'Streaming music' }).click()
  await page.getByPlaceholder(/Paste a YouTube link/).fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
  await page.getByPlaceholder(/^Name/).fill('Test song')
  await page.getByRole('button', { name: 'Save' }).click()
  await page.locator('.music-list').first().getByRole('button', { name: '▶ Play' }).click()
  const seconds = async () => {
    const text = (await page.locator('.music-now .music-time').first().textContent()) ?? '0:00'
    const [m, s] = text.split(':').map(Number)
    return m * 60 + s
  }
  await expect.poll(seconds, { timeout: 40_000 }).toBeGreaterThan(1) // it is really playing
  const before = await seconds()
  await page.getByTitle('Forward 10 seconds').click()
  await expect.poll(seconds, { timeout: 10_000 }).toBeGreaterThan(before + 8)
  await app.close()
})

test('songs in a music folder play one after another', async () => {
  const { app, page } = await launch('dm')
  await page.getByRole('button', { name: 'Sound' }).click()
  await page.getByRole('button', { name: 'Streaming music' }).click()
  await expect(page.locator('.music-folder summary')).toContainText('Battle')
  await page.locator('.music-folder').getByRole('button', { name: '▶ Play' }).first().click()
  await expect(page.locator('.music-now .track-name')).toHaveText('First song')
  await page.getByTitle('Next song').click()
  await expect(page.locator('.music-now .track-name')).toHaveText('Second song')
  await app.close()
})

test('right-clicking a wiki folder or page shows the Obsidian-style menu and the actions work', async () => {
  const { app, page, root } = await launch('dm', (r) => {
    mkdirSync(join(r, 'notes', 'Places'), { recursive: true })
    writeFileSync(join(r, 'notes', 'Places', 'Inn.md'), '# Inn')
  })
  await page.locator('.wiki-tree').getByText('Places').click({ button: 'right' })
  for (const label of ['New note', 'New folder', 'Make a copy', 'Move folder to…', 'Search in folder', 'Show in system explorer', 'Rename…', 'Delete']) {
    await expect(page.locator('.context-menu').getByRole('button', { name: label })).toBeVisible()
  }
  await page.locator('.context-menu').getByRole('button', { name: 'Make a copy' }).click()
  await expect.poll(() => existsSync(join(root, 'notes', 'Places 1', 'Inn.md'))).toBe(true)
  // a page: copy and its menu
  await page.locator('.wiki-tree').getByRole('button', { name: '▸ Places', exact: true }).click()
  await page.locator('.wiki-tree').getByText('Inn', { exact: true }).first().click({ button: 'right' })
  await expect(page.locator('.context-menu').getByRole('button', { name: 'Open in default app' })).toBeVisible()
  await page.locator('.context-menu').getByRole('button', { name: 'Make a copy' }).click()
  await expect.poll(() => existsSync(join(root, 'notes', 'Places', 'Inn 1.md'))).toBe(true)
  await app.close()
})

test('a cleric gets missing features and spells, prepares from the class list and sends the sheet', async () => {
  const cleric = {
    schemaVersion: 1, id: 'e2ecleric', name: 'Test Cleric',
    manualValues: { classes: [{ name: 'Cleric', subclass: 'Light Domain', level: 6, hitDie: 8 }], maxHp: 40, proficiencyBonus: 3, armorClass: 16, speed: 30, initiativeBonus: 0 },
    spells: [{ id: 's1', spellId: null, name: 'Flaming Sphere', level: 2, prepared: true, notes: 'Always Prepared' }]
  }
  const { app, page, root } = await launch('player', (r) => writeFileSync(join(r, 'characters', 'test-cleric-e2ecle.json'), JSON.stringify(cleric)), 'Test Cleric')
  await page.getByRole('button', { name: 'Check sheet' }).click()
  await expect(page.getByText(/Improved Warding Flare \(Light Domain 6/)).toBeVisible()
  await expect(page.getByText('Remove Flaming Sphere')).toBeVisible()
  await page.getByRole('button', { name: /^Apply \d+ changes/ }).click()
  await page.getByRole('tab', { name: 'Spells' }).click()
  await expect(page.getByText(/prepared 0 \/ 10/).first()).toBeVisible()
  await page.locator('summary', { hasText: '1st' }).click()
  await page.locator('.class-spells').getByLabel('Bless', { exact: true }).check()
  await expect(page.getByText(/prepared 1 \/ 10/).first()).toBeVisible()
  await page.setViewportSize({ width: 1200, height: 800 })
  await expect(page.locator('.spell-head')).toContainText('Casting time')
  expect(await page.locator('.spell-table').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0)
  await page.locator('.spell-table').scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'test-results/spells-tab.png' })
  await page.setViewportSize({ width: 1800, height: 900 })
  await page.screenshot({ path: 'test-results/spells-wide.png' })
  await page.getByRole('button', { name: 'Send to DM' }).click()
  await expect.poll(() => readdirSync(join(root, 'send')).sort(), { timeout: 20000 }).toEqual(['test-cleric-e2ecle.json', 'test-cleric-e2ecle.pdf'])
  expect(readFileSync(join(root, 'send', 'test-cleric-e2ecle.pdf')).subarray(0, 4).toString()).toBe('%PDF')
  await page.getByRole('button', { name: 'Level up' }).click()
  await page.locator('.class-card', { hasText: 'Cleric' }).click()
  await page.getByRole('button', { name: 'Next' }).click()
  // A typed hit point roll counts without a further button; one the die cannot show blocks Next.
  await page.locator('.modal').getByPlaceholder('d8 roll').fill('15')
  await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled()
  await page.locator('.modal').getByPlaceholder('d8 roll').fill('5')
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Next' }).click()
  await page.locator('.pick-option', { hasText: 'Death Ward' }).locator('input').check()
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Finish level up' }).click()
  await expect(page.getByText('Always prepared: Arcane Eye')).toBeVisible()
  await expect(page.getByText(/Hit points \+\d+ \(rolled 5 /)).toBeVisible()
  await page.locator('.modal').getByRole('button', { name: 'Send to DM' }).click()
  await expect(page.getByText(/put in /)).toBeVisible({ timeout: 20000 })
  await page.locator('.modal').getByRole('button', { name: 'Close' }).click()
  const level = page.locator('.top-stats .stat', { hasText: 'Level' }).locator('.stat-value')
  await expect(level).toHaveText('7')
  page.once('dialog', (d) => void d.accept())
  await page.getByRole('button', { name: 'Undo level up' }).click()
  await expect(level).toHaveText('6')
  await expect(page.getByRole('button', { name: 'Undo level up' })).toHaveCount(0)
  await app.close()
})

test('a fresh DM install starts without asking for a character', async () => {
  const userData = mkdtempSync(join(tmpdir(), 'dnd-e2e-fresh-'))
  const app = await electron.launch({ args: ['.', `--user-data-dir=${userData}`], cwd: process.cwd(), env: ENV })
  const page = await app.firstWindow()
  await expect(page.getByRole('button', { name: 'Encounters' })).toBeVisible()
  await expect(page.locator('.picker-backdrop')).toHaveCount(0)
  await page.getByRole('button', { name: 'Characters' }).click()
  await page.locator('.picker').getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('.picker-backdrop')).toHaveCount(0)
  await app.close()
})

test('the sheet never rolls: no roll log, and death saves and hit dice take typed results', async () => {
  const fighter = {
    schemaVersion: 1, id: 'e2efighter', name: 'Test Fighter',
    manualValues: { classes: [{ name: 'Fighter', subclass: '', level: 3, hitDie: 10 }], maxHp: 28, proficiencyBonus: 2, armorClass: 16, speed: 30, initiativeBonus: 0 },
    state: { hpCurrent: 0 }
  }
  const { app, page } = await launch('player', (r) => writeFileSync(join(r, 'characters', 'test-fighter-e2efig.json'), JSON.stringify(fighter)), 'Test Fighter')
  await expect(page.locator('.hp-current')).toHaveText('0')
  await expect(page.locator('.roll-log')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Roll', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Natural 20' }).click()
  await expect(page.locator('.hp-current')).toHaveText('1')
  const spend = page.getByRole('button', { name: 'Spend' })
  await expect(spend).toBeDisabled()
  await page.getByPlaceholder('d10 roll').fill('11')
  await expect(spend).toBeDisabled()
  await page.getByPlaceholder('d10 roll').fill('6')
  await spend.click()
  await expect(page.locator('.hp-current')).toHaveText('7')
  await expect(page.locator('.hit-die-row')).toContainText('d10: 2 / 3')
  await app.close()
})

test('a character file from before the sheet tools opens, rests and is sent to the DM with nothing lost', async () => {
  const old = {
    schemaVersion: 1, id: 'e2eoldfile', name: 'Test Veteran',
    manualValues: { classes: [{ name: 'Wizard', subclass: '', level: 3, hitDie: 6 }], maxHp: 20, proficiencyBonus: 2, armorClass: 12, speed: 30, initiativeBonus: 0 },
    spellcasting: { ability: 'int', slotsMax: [4, 2, 0, 0, 0, 0, 0, 0, 0] },
    spells: [{ id: 's1', spellId: null, name: 'Test Spell', level: 1, prepared: true, notes: 'kept note' }],
    inventory: [{ id: 'i1', itemId: null, name: 'Test staff', quantity: 1, weight: 4, equipped: true, attuned: true, notes: '' }],
    state: { hpCurrent: 5, spellSlotsUsed: [2, 0, 0, 0, 0, 0, 0, 0, 0], conditions: ['Prone'] }
  }
  const file = 'test-veteran-e2eold.json'
  const { app, page, root } = await launch('player', (r) => writeFileSync(join(r, 'characters', file), JSON.stringify(old)), 'Test Veteran')
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await expect(page.locator('.hp-current')).toHaveText('5')
  await page.getByRole('button', { name: 'Short Rest' }).click()
  page.once('dialog', (d) => void d.accept())
  await page.getByRole('button', { name: 'Long Rest' }).click()
  await expect(page.locator('.hp-current')).toHaveText('20')
  await expect(page.getByRole('dialog', { name: 'Regain charges' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Send to DM' }).click()
  await expect.poll(() => readdirSync(join(root, 'send')).filter((f) => f.endsWith('.json') || f.endsWith('.pdf')).length, { timeout: 20000 }).toBe(2)
  const sent = JSON.parse(readFileSync(join(root, 'send', readdirSync(join(root, 'send')).find((f) => f.endsWith('.json'))!), 'utf-8'))
  expect(sent.spells).toMatchObject(old.spells)
  expect(sent.inventory).toMatchObject(old.inventory)
  expect(sent.state).toMatchObject({ hpCurrent: 20, conditions: ['Prone'], spellSlotsUsed: [0, 0, 0, 0, 0, 0, 0, 0, 0] })
  expect(errors).toEqual([])
  await app.close()
})

test('casting spends a slot and tracks concentration through damage', async () => {
  const details = { school: 'Enchantment', castingTime: 'Action', range: '30 feet', components: 'V, S', duration: '1 minute', concentration: true, ritual: false, description: 'A test spell.', higherLevels: 'More targets.', classes: ['Cleric'], source: 'test' }
  const cleric = {
    schemaVersion: 1, id: 'e2ecaster', name: 'Test Caster',
    manualValues: { classes: [{ name: 'Cleric', subclass: '', level: 3, hitDie: 8 }], maxHp: 40, proficiencyBonus: 2, armorClass: 16, speed: 30, initiativeBonus: 0 },
    spellcasting: { ability: 'wis', slotsMax: [4, 2, 0, 0, 0, 0, 0, 0, 0] },
    spells: [{ id: 's1', spellId: null, name: 'Bless', level: 1, prepared: true, notes: '', details }],
    state: { hpCurrent: 40 }
  }
  const { app, page } = await launch('player', (r) => writeFileSync(join(r, 'characters', 'test-caster-e2ecas.json'), JSON.stringify(cleric)), 'Test Caster')
  await page.getByRole('tab', { name: 'Spells' }).click()
  const cast = page.getByRole('button', { name: 'Cast Bless', exact: true })
  const used = page.locator('.slot-row').first().locator('.pip.used')
  await cast.click()
  await expect(page.locator('.cast-chooser')).toContainText('More targets.')
  await page.getByRole('button', { name: '1st level slot (4 left)' }).click()
  await expect(used).toHaveCount(1)
  await page.locator('.message').getByRole('button', { name: 'Undo' }).click()
  await expect(used).toHaveCount(0)
  await expect(page.locator('.concentration-bar')).toHaveCount(0)
  await cast.click()
  await page.getByRole('button', { name: '1st level slot (4 left)' }).click()
  await expect(used).toHaveCount(1)
  await expect(page.locator('.concentration-bar')).toContainText('Bless')
  await page.getByPlaceholder('Amount').fill('24')
  await page.getByRole('button', { name: 'Damage', exact: true }).click()
  await expect(page.locator('.concentration-bar')).toContainText('DC 12')
  await page.screenshot({ path: 'test-results/concentration.png' })
  await page.getByRole('button', { name: 'Lost', exact: true }).click()
  await expect(page.locator('.concentration-bar')).toHaveCount(0)
  await app.close()
})

test('item charges are regained by a typed amount after a long rest, and only 3 items attune', async () => {
  const item = (id: string, extra: object) => ({ id, itemId: null, name: id, quantity: 1, weight: 0, equipped: false, attuned: false, notes: '', ...extra })
  const wizard = {
    schemaVersion: 1, id: 'e2echarge', name: 'Test Wizard',
    manualValues: { classes: [{ name: 'Wizard', subclass: '', level: 3, hitDie: 6 }], maxHp: 20, proficiencyBonus: 2, armorClass: 12, speed: 30, initiativeBonus: 0 },
    inventory: [item('Test wand', { charges: { max: 7, used: 0, resetOn: 'long' } }), item('One', { attuned: true }), item('Two', { attuned: true }), item('Three', { attuned: true })],
    state: { hpCurrent: 20 }
  }
  const { app, page } = await launch('player', (r) => writeFileSync(join(r, 'characters', 'test-wizard-e2echa.json'), JSON.stringify(wizard)), 'Test Wizard')
  await page.getByRole('tab', { name: 'Inventory' }).click()
  const wand = page.locator('table.inventory tbody tr').first()
  await wand.locator('.pip').nth(4).click()
  await expect(wand.locator('.pip.used')).toHaveCount(5)
  await wand.locator('input[type="checkbox"]').nth(1).click()
  await expect(page.getByRole('alert')).toHaveText('Only 3 items can be attuned.')
  await expect(wand.locator('input[type="checkbox"]').nth(1)).not.toBeChecked()
  page.on('dialog', (d) => void d.accept())
  await page.getByRole('button', { name: 'Long Rest' }).click()
  const dialog = page.getByRole('dialog', { name: 'Regain charges' })
  await dialog.getByPlaceholder('All').fill('3')
  await page.screenshot({ path: 'test-results/recharge.png' })
  await dialog.getByRole('button', { name: 'Regain' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(wand.locator('.pip.used')).toHaveCount(2)
  await page.screenshot({ path: 'test-results/charges.png' })
  await app.close()
})


test('an Artificer learns an infusion, infuses an item, and removing the item frees it', async () => {
  const item = (id: string) => ({ id, itemId: null, name: id, quantity: 1, weight: 0, equipped: false, attuned: false, notes: '' })
  const artificer = {
    schemaVersion: 1, id: 'e2einfus', name: 'Test Artificer',
    manualValues: { classes: [{ name: 'Artificer', subclass: '', level: 2, hitDie: 8 }], maxHp: 15, proficiencyBonus: 2, armorClass: 14, speed: 30, initiativeBonus: 0 },
    inventory: [item('Test hammer')],
    state: { hpCurrent: 15 }
  }
  const { app, page } = await launch('player', (r) => writeFileSync(join(r, 'characters', 'test-artificer-e2einf.json'), JSON.stringify(artificer)), 'Test Artificer')
  await page.getByRole('tab', { name: /Features/ }).click()
  await expect(page.getByText('Infusions (known 0 / 4 · infused items 0 / 2)')).toBeVisible()
  await page.getByRole('button', { name: 'Edit sheet' }).click()
  const learn = page.getByLabel('Learn an infusion')
  await expect(learn.locator('option', { hasText: 'Boots of the Winding Path' })).toHaveCount(0) // 6th level
  await learn.selectOption({ label: 'Enhanced Weapon' })
  await page.getByLabel('Infused item').selectOption({ label: 'Test hammer' })
  await expect(page.getByText('Infusions (known 1 / 4 · infused items 1 / 2)')).toBeVisible()
  await page.screenshot({ path: 'test-results/infusions.png', fullPage: true })
  await page.getByRole('tab', { name: 'Inventory' }).click()
  await expect(page.getByText('Infused: Enhanced Weapon')).toBeVisible()
  await page.getByTitle('Remove item').click()
  await page.getByRole('tab', { name: /Features/ }).click()
  await expect(page.getByText('Infusions (known 1 / 4 · infused items 0 / 2)')).toBeVisible()
  await app.close()
})

test('a Circle of the Land druid chooses a land, and changing it swaps the always-prepared spells', async () => {
  const druid = {
    schemaVersion: 1, id: 'e2eland', name: 'Test Land Druid',
    manualValues: { classes: [{ name: 'Druid', subclass: 'Circle of the Land', level: 3, hitDie: 8 }], maxHp: 24, proficiencyBonus: 2, armorClass: 14, speed: 30, initiativeBonus: 0 },
    spellcasting: { ability: 'wis', slotsMax: [4, 2, 0, 0, 0, 0, 0, 0, 0] },
    state: { hpCurrent: 24 }
  }
  const file = 'test-land-druid-e2elan.json'
  const { app, page, root } = await launch('player', (r) => writeFileSync(join(r, 'characters', file), JSON.stringify(druid)), 'Test Land Druid')
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.getByRole('tab', { name: 'Spells' }).click()
  const land = page.getByLabel('Land (choose after a Long Rest)')
  const always = page.locator('.spell-block', { has: page.locator('.chip', { hasText: 'Always prepared' }) }).locator('.spell-name-wrap > button')
  await land.selectOption('arid')
  await expect(always).toHaveText(['Fire Bolt', 'Burning Hands', 'Blur'])
  await page.screenshot({ path: 'test-results/land.png', fullPage: true })
  await land.selectOption('polar')
  await expect(always).toHaveText(['Ray of Frost', 'Fog Cloud', 'Hold Person'])
  for (const gone of ['Fire Bolt', 'Burning Hands', 'Blur']) await expect(page.getByRole('button', { name: gone, exact: true })).toHaveCount(0)
  await expect(land).toHaveValue('polar')
  await expect.poll(() => JSON.parse(readFileSync(join(root, 'characters', file), 'utf-8')).manualValues.classes[0].land).toBe('polar')
  expect(errors).toEqual([])
  await app.close()
})

// Searches for each word and reports the result buttons.
async function search(page: Page, words: string) {
  const dialog = page.getByRole('dialog', { name: 'Search' })
  await dialog.getByLabel('Search the rules').fill(words)
  return dialog.locator('.search-results button')
}

test('the DM searches with Ctrl+K and no character open, and finds monsters and conditions', async () => {
  const { app, page } = await launch('dm')
  await page.keyboard.press('Control+k')
  const results = await search(page, 'goblin')
  await expect(results.filter({ hasText: 'monster' }).first()).toContainText('Goblin')
  await results.filter({ hasText: /^Goblin Warrior/ }).click()
  await expect(page.locator('.search-text')).toContainText('HP:')
  await page.screenshot({ path: 'test-results/search-monster.png' })
  await search(page, 'prone')
  await results.filter({ hasText: 'condition' }).first().click()
  await expect(page.locator('.search-text')).toContainText('Restricted Movement.')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Search' })).toHaveCount(0)
  await app.close()
})

// A real players' build, given the whole data pack, so only the build itself keeps monsters out. Built once per run.
let built = ''
function playerBuild(): string {
  if (built) return built
  const out = join(process.cwd(), 'test-results', 'player-build')
  execSync(`npx electron-vite build --outDir "${out}"`, { env: { ...process.env, VITE_EDITION: 'player', MAIN_VITE_EDITION: 'player' }, stdio: 'pipe' })
  cpSync(join(process.cwd(), '..', 'data-pack'), join(out, 'data-pack'), { recursive: true })
  return (built = join(out, 'main', 'index.js'))
}

test("the players' build searches the books but has no monsters, and shows condition rules on the sheet", async () => {
  test.setTimeout(180_000)
  const barbarian = {
    schemaVersion: 1, id: 'e2eprone', name: 'Test Barbarian',
    manualValues: { classes: [{ name: 'Barbarian', subclass: '', level: 1, hitDie: 12 }], maxHp: 14, proficiencyBonus: 2, armorClass: 14, speed: 30, initiativeBonus: 0 },
    state: { hpCurrent: 14, conditions: ['Prone'] }
  }
  const { app, page } = await launch('player', (r) => writeFileSync(join(r, 'characters', 'test-barbarian-e2epro.json'), JSON.stringify(barbarian)), 'Test Barbarian', playerBuild())
  await expect(page.locator('.app-name')).toHaveText('Heroes Toolbox')
  await expect(page.locator('.tag', { hasText: 'Prone' })).toHaveAttribute('title', /Restricted Movement\./)
  await page.getByRole('button', { name: 'Search' }).click()
  const results = await search(page, 'prone')
  await results.filter({ hasText: 'condition' }).first().click()
  await expect(page.locator('.search-text')).toContainText('Restricted Movement.')
  await page.screenshot({ path: 'test-results/search.png' })
  await search(page, 'goblin')
  await expect(page.locator('.search-results li').first()).toBeVisible()
  await expect(results.filter({ hasText: 'monster' })).toHaveCount(0)
  await expect(results.filter({ hasText: /^Goblin Warrior/ })).toHaveCount(0)
  await page.keyboard.press('Escape') // closes the search
  await page.getByRole('button', { name: 'Content editor' }).click()
  const kinds = page.locator('.content-editor header select option')
  await expect(kinds.filter({ hasText: 'Spells' })).toHaveCount(1)
  await expect(kinds.filter({ hasText: 'Monsters' })).toHaveCount(0)
  await app.close()
})

test("in the players' build a companion keeps its HP, and a Druid's known form spends a Wild Shape use", async () => {
  test.setTimeout(180_000)
  const druid = {
    schemaVersion: 1, id: 'e2edruid', name: 'Test Druid',
    manualValues: { classes: [{ name: 'Druid', subclass: '', level: 2, hitDie: 8 }], maxHp: 15, proficiencyBonus: 2, armorClass: 14, speed: 30, initiativeBonus: 0 },
    customEffects: [{ id: 'w', name: 'Wild Shape', kind: 'feature', source: 'Druid 2', description: 'Test shape rules.', activation: 'bonus', active: true, uses: { max: 1, used: 0, resetOn: 'long' }, modifiers: [], triggers: [], duration: { type: 'permanent' } }],
    state: { hpCurrent: 15 }
  }
  const file = 'test-druid-e2edru.json'
  const { app, page, root } = await launch('player', (r) => writeFileSync(join(r, 'characters', file), JSON.stringify(druid)), 'Test Druid', playerBuild())
  await page.getByRole('tab', { name: 'Companions' }).click()
  await page.getByLabel('Add a beast').fill('cat')
  await page.locator('.beast-matches button', { hasText: /^Cat / }).click()
  const cat = page.locator('.companion')
  await cat.getByPlaceholder('amount').fill('1')
  await cat.getByRole('button', { name: 'Damage' }).click()
  await expect(cat.locator('.companion-hp')).toHaveText('HP 1 /')
  await page.getByLabel('Add a known form').fill('wolf')
  await page.locator('.beast-matches button', { hasText: /^Wolf / }).click()
  await page.getByRole('button', { name: 'Use form' }).click()
  const form = page.getByRole('complementary', { name: 'Wild Shape form' })
  await expect(form).toContainText('Test shape rules.')
  await expect(page.getByText('Wild Shape (0 / 1 uses left)')).toBeVisible()
  await page.getByRole('button', { name: 'Use form' }).click()
  await expect(page.getByRole('alert')).toHaveText('No Wild Shape uses left.')
  await page.screenshot({ path: 'test-results/companions.png', fullPage: true })
  await page.getByRole('tab', { name: 'Combat' }).click()
  await expect(form).toContainText('Wolf')
  await expect.poll(() => JSON.parse(readFileSync(join(root, 'characters', file), 'utf-8')).companions?.[0].hpCurrent).toBe(1)
  await page.reload()
  await page.locator('.picker-list li', { hasText: 'Test Druid' }).getByRole('button', { name: 'Open' }).click()
  await page.getByRole('tab', { name: 'Companions' }).click()
  await expect(cat.locator('.companion-hp')).toHaveText('HP 1 /')
  await app.close()
})

// The character creator, in the players' build. Pick by visible label text.
const creator = (page: Page) => page.locator('.modal.creator')
const pick = (page: Page, text: string | RegExp) => creator(page).locator('.pick-option', { hasText: text }).locator('input').check()
const requirement = (page: Page, prompt: string | RegExp) => creator(page).locator('.requirement', { has: page.locator('h4', { hasText: prompt }) })
async function next(page: Page, shot?: string) {
  if (shot) await page.screenshot({ path: `test-results/creator-${shot}.png` })
  await creator(page).getByRole('button', { name: 'Next' }).click()
}
// Class, background (Farmer: Str +2, Con +1) and species (Dwarf) steps.
async function startCreator(page: Page, name: string, cls: string, shots = false) {
  await page.getByRole('button', { name: 'New character' }).click()
  await creator(page).getByLabel('Name', { exact: true }).fill(name)
  await creator(page).locator('.class-card', { hasText: cls }).click()
  await next(page, shots ? '1-class' : undefined)
  await pick(page, /^Farmer$/)
  await creator(page).getByLabel('Strength increase').selectOption('2')
  await creator(page).getByLabel('Constitution increase').selectOption('1')
  await next(page, shots ? '2-background' : undefined)
  await pick(page, /^Dwarf$/)
  await pick(page, /^Elvish$/)
  await pick(page, /^Giant$/)
  await next(page, shots ? '3-species' : undefined)
}

test("in the players' build a level 1 Fighter is created with hit points, armour, attacks and background skills", async () => {
  test.setTimeout(180_000)
  const { app, page, root } = await launch('player', undefined, null, playerBuild())
  await startCreator(page, 'Test Builder', 'Fighter', true)
  for (const [ability, score] of [['Strength', '15'], ['Dexterity', '14'], ['Constitution', '13'], ['Intelligence', '8'], ['Wisdom', '12'], ['Charisma', '10']]) {
    await creator(page).getByLabel(ability, { exact: true }).selectOption(score)
  }
  await next(page, '4-abilities')
  // A skill the background already gives is counted once, and the step asks for another.
  await pick(page, /^Animal Handling$/)
  await pick(page, /^Athletics$/)
  await expect(creator(page).getByText('Animal Handling is already granted by your background. Choose another skill.')).toBeVisible()
  await expect(creator(page).getByRole('button', { name: 'Next' })).toBeDisabled()
  await creator(page).locator('.pick-option', { hasText: /^Animal Handling$/ }).locator('input').uncheck()
  await pick(page, /^Perception$/)
  await pick(page, /^Archery$/)
  for (const weapon of ['Greatsword', 'Flail', 'Javelin']) await pick(page, new RegExp(`^${weapon} \\(`))
  await next(page, '5-class-choices')
  await next(page, '6-spells')
  await requirement(page, 'Fighter equipment').locator('.pick-option', { hasText: /^A:/ }).locator('input').check()
  await requirement(page, 'Background equipment').locator('.pick-option', { hasText: /^B:/ }).locator('input').check()
  await next(page, '7-equipment')
  // Review lists the new features with their text, and what to apply by hand.
  await expect(creator(page).locator('summary', { hasText: /^Tough/ })).toBeVisible()
  await expect(creator(page).locator('summary', { hasText: /^Archery/ })).toBeVisible()
  await expect(creator(page).getByText('Fighting Style Archery: recorded as a feature. Apply its benefits by hand.')).toBeVisible()
  await page.screenshot({ path: 'test-results/creator-8-review.png' })
  await creator(page).getByRole('button', { name: 'Create' }).click()
  await expect(creator(page)).toHaveCount(0)
  // d10 + 2 (Constitution 14) + 2 (Tough) + 1 (Dwarven Toughness)
  await expect(page.locator('.hp-max')).toHaveText('15')
  await expect(page.locator('.stat', { hasText: 'Armor Class' }).locator('.stat-value')).toHaveText('16')
  await expect(page.locator('table.attacks')).toContainText('Greatsword')
  await expect(page.locator('.skill-row', { hasText: 'Animal Handling' }).locator('.prof-dot')).toHaveClass(/proficient/)
  await expect(page.locator('.skill-row', { hasText: 'Nature' }).locator('.prof-dot')).toHaveClass(/proficient/)
  await page.screenshot({ path: 'test-results/creator-9-sheet.png' })
  await expect.poll(() => readdirSync(join(root, 'characters')).length).toBe(1)
  await app.close()
})

test("in the players' build a level 1 Wizard prepares from the spellbook chosen first and gets spell slots", async () => {
  test.setTimeout(180_000)
  const { app, page } = await launch('player', undefined, null, playerBuild())
  await startCreator(page, 'Test Scholar', 'Wizard')
  // Typed rolls: a total the dice cannot make, or a blank, blocks Next.
  await creator(page).getByLabel('Rolled at the table').check()
  for (const ability of ['Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom']) await creator(page).getByLabel(ability, { exact: true }).fill('12')
  await creator(page).getByLabel('Charisma', { exact: true }).fill('19')
  await expect(creator(page).getByText('Type six rolled totals, each a whole number from 3 to 18.')).toBeVisible()
  await expect(creator(page).getByRole('button', { name: 'Next' })).toBeDisabled()
  await creator(page).getByLabel('Point buy').check()
  for (const ability of ['Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma']) await creator(page).getByLabel(ability, { exact: true }).fill('15')
  await expect(creator(page).getByText('These scores cost 54 points. You have 27.')).toBeVisible()
  await expect(creator(page).getByRole('button', { name: 'Next' })).toBeDisabled()
  for (const ability of ['Strength', 'Wisdom', 'Charisma']) await creator(page).getByLabel(ability, { exact: true }).fill('8')
  await page.screenshot({ path: 'test-results/creator-4-point-buy.png' })
  await next(page)
  await pick(page, /^Arcana$/)
  await pick(page, /^History$/)
  await next(page)
  const book = requirement(page, 'Spellbook')
  const prepared = requirement(page, /^Prepare/)
  await expect(prepared.locator('.pick-option')).toHaveCount(0)
  for (let i = 0; i < 3; i++) await requirement(page, /cantrip/).locator('.pick-option input').nth(i).check()
  for (let i = 0; i < 6; i++) await book.locator('.pick-option input').nth(i).check()
  await expect(prepared.locator('.pick-option')).toHaveCount(6)
  const first = (await book.locator('.pick-option').first().textContent())!.trim()
  for (let i = 0; i < 4; i++) await prepared.locator('.pick-option input').nth(i).check()
  await next(page, '6-wizard-spells')
  await requirement(page, 'Wizard equipment').locator('.pick-option input').first().check()
  await requirement(page, 'Background equipment').locator('.pick-option input').first().check()
  await next(page)
  await creator(page).getByRole('button', { name: 'Create' }).click()
  await page.getByRole('tab', { name: 'Spells' }).click()
  await expect(page.locator('.slot-row').first()).toContainText('1st')
  await expect(page.locator('.slot-row').first().locator('.pip')).toHaveCount(2)
  await expect(page.getByRole('button', { name: first, exact: true })).toBeVisible()
  await app.close()
})

test('closing the creator half way saves nothing and returns to the character list', async () => {
  const { app, page, root } = await launch('player', undefined, null)
  await page.getByRole('button', { name: 'New character' }).click()
  await creator(page).getByLabel('Name', { exact: true }).fill('Test Quitter')
  await creator(page).locator('.class-card', { hasText: 'Rogue' }).click()
  page.once('dialog', (d) => void d.accept())
  await creator(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(creator(page)).toHaveCount(0)
  await expect(page.locator('.picker')).toContainText('No characters yet.')
  expect(readdirSync(join(root, 'characters'))).toEqual([])
  await app.close()
})

test('an unfinished pick on the Species step blocks that step, even when the Background step asks the same thing', async () => {
  const { app, page } = await launch('player', undefined, null)
  await page.getByRole('button', { name: 'New character' }).click()
  await creator(page).getByLabel('Name', { exact: true }).fill('Test Twice')
  await creator(page).locator('.class-card', { hasText: 'Fighter' }).click()
  await next(page)
  // Charlatan's Origin feat is Skilled; Human Versatile takes Skilled again (it is repeatable).
  await pick(page, /^Charlatan$/)
  await creator(page).getByLabel('Dexterity increase').selectOption('2')
  await creator(page).getByLabel('Constitution increase').selectOption('1')
  for (const skill of ['Arcana', 'History', 'Insight']) await requirement(page, 'Skilled').locator('.pick-option', { hasText: new RegExp(`^${skill}$`) }).locator('input').check()
  await next(page)
  await pick(page, /^Human$/)
  if (await requirement(page, 'Choose your size').count()) await pick(page, /^Medium$/)
  await requirement(page, 'Skillful').locator('.pick-option', { hasText: /^Medicine$/ }).locator('input').check()
  await requirement(page, 'Versatile').locator('.pick-option', { hasText: /^Skilled$/ }).locator('input').check()
  await pick(page, /^Elvish$/)
  await pick(page, /^Giant$/)
  await expect(creator(page).locator('.creator-problems')).toContainText('Skilled: choose 3 skills or tools (0/3)')
  await expect(creator(page).getByRole('button', { name: 'Next' })).toBeDisabled()
  await creator(page).getByRole('button', { name: 'Back' }).click()
  await expect(creator(page).getByRole('button', { name: 'Next' })).toBeEnabled()
  await app.close()
})

// A creator Fighter whose starting level is above 1, up to and including Create.
async function createFighter(page: Page, name: string, level: string) {
  await page.getByRole('button', { name: 'New character' }).click()
  await creator(page).getByLabel('Starting level').fill(level)
  await creator(page).getByLabel('Name', { exact: true }).fill(name)
  await creator(page).locator('.class-card', { hasText: 'Fighter' }).click()
  await next(page)
  await pick(page, /^Farmer$/)
  await creator(page).getByLabel('Strength increase').selectOption('2')
  await creator(page).getByLabel('Constitution increase').selectOption('1')
  await next(page)
  await pick(page, /^Dwarf$/)
  await pick(page, /^Elvish$/)
  await pick(page, /^Giant$/)
  await next(page)
  for (const [ability, score] of [['Strength', '15'], ['Dexterity', '14'], ['Constitution', '13'], ['Intelligence', '8'], ['Wisdom', '12'], ['Charisma', '10']]) {
    await creator(page).getByLabel(ability, { exact: true }).selectOption(score)
  }
  await next(page)
  await pick(page, /^Athletics$/)
  await pick(page, /^Perception$/)
  await pick(page, /^Archery$/)
  for (const weapon of ['Greatsword', 'Flail', 'Javelin']) await pick(page, new RegExp(`^${weapon} [(]`))
  await next(page)
  await next(page)
  await requirement(page, 'Fighter equipment').locator('.pick-option', { hasText: /^A:/ }).locator('input').check()
  await requirement(page, 'Background equipment').locator('.pick-option', { hasText: /^B:/ }).locator('input').check()
  await next(page)
  await creator(page).getByRole('button', { name: 'Create' }).click()
}
const levelUp = (page: Page) => page.locator('.modal.levelup')
const sheetLevel = (page: Page) => page.locator('.top-stats .stat', { hasText: 'Level' }).locator('.stat-value')
const savedLevels = (root: string) => readdirSync(join(root, 'characters')).map((f) => JSON.parse(readFileSync(join(root, 'characters', f), 'utf-8')).manualValues.classes[0].level)
// One round of a starting-level run: the class is already picked; choose() answers the choices step.
async function levelRound(page: Page, title: string, choose?: () => Promise<void>) {
  await expect(levelUp(page).getByRole('heading', { name: title })).toBeVisible()
  await expect(levelUp(page).locator('.class-card.on')).toContainText('Fighter')
  for (let i = 0; i < 3; i++) await levelUp(page).getByRole('button', { name: 'Next' }).click()
  await choose?.()
  await levelUp(page).getByRole('button', { name: 'Next' }).click()
  await levelUp(page).getByRole('button', { name: 'Finish level up' }).click()
}

test("in the players' build a Fighter starting at level 5 is levelled four times after Create", async () => {
  test.setTimeout(180_000)
  const { app, page, root } = await launch('player', undefined, null, playerBuild())
  await createFighter(page, 'Test Veteran', '5')
  const nextLevel = () => levelUp(page).getByRole('button', { name: 'Next level' }).click()
  await levelRound(page, 'Level 2 of 5')
  await nextLevel()
  await levelRound(page, 'Level 3 of 5', () => levelUp(page).locator('.requirement', { hasText: /subclass/i }).locator('.pick-option input').first().check())
  await nextLevel()
  await levelRound(page, 'Level 4 of 5', async () => {
    await levelUp(page).locator('.asi-grid .pick-option', { hasText: 'Strength' }).locator('input').check()
    await levelUp(page).locator('.requirement', { hasText: 'Weapon Mastery' }).locator('.pick-option input:not(:checked)').first().check()
    await page.screenshot({ path: 'test-results/creator-10-level-4.png' })
  })
  await nextLevel()
  await levelRound(page, 'Level 5 of 5')
  await expect(levelUp(page).getByRole('button', { name: 'Next level' })).toHaveCount(0)
  await levelUp(page).getByRole('button', { name: 'Close' }).click()
  await expect(levelUp(page)).toHaveCount(0)
  await expect(sheetLevel(page)).toHaveText('5')
  await expect.poll(() => savedLevels(root)).toEqual([5])
  await app.close()
})

test('closing a starting-level run part way leaves a saved character that can be undone and levelled later', async () => {
  const { app, page, root } = await launch('player', undefined, null)
  await createFighter(page, 'Test Halfway', '4')
  await levelRound(page, 'Level 2 of 4')
  await expect.poll(() => savedLevels(root)).toEqual([2]) // saved before the run goes on
  await levelUp(page).getByRole('button', { name: 'Next level' }).click()
  await levelUp(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(levelUp(page)).toHaveCount(0)
  await expect(sheetLevel(page)).toHaveText('2')
  await expect.poll(() => savedLevels(root)).toEqual([2])
  // The run is over: Level up is the ordinary wizard again, with no class picked.
  await page.getByRole('button', { name: 'Level up', exact: true }).click()
  await expect(levelUp(page).getByRole('heading', { name: 'Level up' })).toBeVisible()
  await expect(levelUp(page).locator('.class-card.on')).toHaveCount(0)
  await levelUp(page).getByRole('button', { name: 'Cancel' }).click()
  page.once('dialog', (d) => void d.accept())
  await page.getByRole('button', { name: 'Undo level up' }).click()
  await expect(sheetLevel(page)).toHaveText('1')
  await app.close()
})

test('a character the DM makes while on another screen is shown on the sheet', async () => {
  const { app, page } = await launch('dm')
  await expect(page.getByRole('button', { name: 'New session recap' })).toBeVisible() // the DM starts in the wiki
  await page.getByRole('button', { name: 'Characters' }).click()
  await createFighter(page, 'Test Warden', '2')
  await expect(levelUp(page).getByRole('heading', { name: 'Level 2 of 2' })).toBeVisible()
  await levelUp(page).getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'Encounters' }).click()
  await page.getByRole('button', { name: 'Characters' }).click()
  await page.getByRole('button', { name: 'Blank sheet' }).click()
  await expect(page.locator('.top-bar')).toBeVisible()
  await app.close()
})

// ---- wiki tabs ---------------------------------------------------------------------------------

const NL = String.fromCharCode(10)
function seedWiki(r: string): void {
  mkdirSync(join(r, 'notes', 'Places'), { recursive: true })
  writeFileSync(join(r, 'notes', 'Places', 'Inn.md'), '# Inn')
  writeFileSync(join(r, 'notes', 'Long.md'), ['# Long', ...Array.from({ length: 300 }, (_, i) => `Line ${i}`)].join(NL + NL))
  writeFileSync(join(r, 'notes', 'Barkeep.md'), `# Barkeep${NL}${NL}Pours ale.`)
}
const wikiTabs = (page: Page) => page.locator('.wiki-tabs .wiki-tab')
const treePage = (page: Page, name: string) => page.locator('.wiki-tree').getByRole('button', { name, exact: true })
const relaunch = async (root: string) => {
  const app = await electron.launch({ args: ['.', `--user-data-dir=${join(root, 'userdata')}`], cwd: process.cwd(), env: ENV })
  const page = await app.firstWindow()
  await page.waitForSelector('.toolbar')
  return { app, page }
}

test('wiki tabs keep their page, scroll, edit mode, open folders and search across screens and restarts', async () => {
  const { app, page, root } = await launch('dm', seedWiki)
  await treePage(page, 'Long').click()
  const main = page.locator('.wiki-page')
  await expect(main).toContainText('Line 299')
  await main.hover()
  await page.mouse.wheel(0, 1500)
  await expect.poll(() => main.evaluate((el) => el.scrollTop)).toBeGreaterThan(500)
  const top = await main.evaluate((el) => el.scrollTop)
  await treePage(page, 'Barkeep').click({ modifiers: ['Control'] })
  await expect(wikiTabs(page)).toHaveCount(2)
  await page.locator('.wiki-title').getByRole('button', { name: 'Edit' }).click()
  await expect(page.locator('.wiki-editor')).toBeVisible()
  await treePage(page, '▸ Places').click()
  await page.getByRole('button', { name: 'Encounters' }).click()
  await page.getByRole('button', { name: 'Wiki' }).click()
  await expect(wikiTabs(page)).toHaveText([/Long/, /Barkeep/])
  await expect(page.locator('.wiki-tab.on')).toContainText('Barkeep')
  await expect(page.locator('.wiki-editor')).toBeVisible()
  await expect(treePage(page, 'Inn')).toBeVisible()
  await wikiTabs(page).first().click()
  await expect(main).toContainText('Line 299')
  await expect.poll(() => main.evaluate((el) => el.scrollTop)).toBeCloseTo(top, -1)
  await page.getByPlaceholder('Search pages and text…').fill('ale')
  await page.getByRole('button', { name: 'Encounters' }).click()
  await page.getByRole('button', { name: 'Wiki' }).click()
  await expect(page.getByPlaceholder('Search pages and text…')).toHaveValue('ale')
  await page.getByRole('button', { name: 'Encounters' }).click()
  await page.getByRole('button', { name: 'Wiki' }).click() // the DM reopens on the wiki
  await app.close()
  const again = await relaunch(root)
  await expect(wikiTabs(again.page)).toHaveText([/Long/, /Barkeep/])
  await expect(again.page.locator('.wiki-tab.on')).toContainText('Long')
  await again.app.close()
})

test('text typed just before leaving the wiki or closing the app is saved', async () => {
  const { app, page, root } = await launch('dm', seedWiki)
  const file = join(root, 'notes', 'Barkeep.md')
  await treePage(page, 'Barkeep').click()
  await page.locator('.wiki-title').getByRole('button', { name: 'Edit' }).click()
  await page.locator('.wiki-editor').fill('typed fast')
  await page.getByRole('button', { name: 'Encounters' }).click()
  await expect.poll(() => readFileSync(file, 'utf-8')).toBe('typed fast')
  await page.getByRole('button', { name: 'Wiki' }).click()
  await page.locator('.wiki-editor').fill('typed before closing')
  await app.close()
  expect(readFileSync(file, 'utf-8')).toBe('typed before closing')
})

test('leaving a page changed on disk while typing keeps both versions', async () => {
  const { app, page, root } = await launch('dm', seedWiki)
  const file = join(root, 'notes', 'Barkeep.md')
  await treePage(page, 'Barkeep').click()
  await treePage(page, 'Long').click({ modifiers: ['Control'] })
  await wikiTabs(page).first().click()
  await page.locator('.wiki-title').getByRole('button', { name: 'Edit' }).click()
  await page.locator('.wiki-editor').fill('mine')
  writeFileSync(file, 'theirs')
  await wikiTabs(page).nth(1).click()
  await expect.poll(() => existsSync(join(root, 'notes', 'Barkeep (my copy).md')) && readFileSync(join(root, 'notes', 'Barkeep (my copy).md'), 'utf-8')).toBe('mine')
  expect(readFileSync(file, 'utf-8')).toBe('theirs')
  // A second time: the first copy is kept and the new one gets the next free name.
  await wikiTabs(page).first().click()
  await expect(page.locator('.wiki-editor')).toHaveValue('theirs')
  await page.locator('.wiki-editor').fill('mine again')
  writeFileSync(file, 'theirs again')
  await wikiTabs(page).nth(1).click()
  await expect.poll(() => existsSync(join(root, 'notes', 'Barkeep (my copy 2).md')) && readFileSync(join(root, 'notes', 'Barkeep (my copy 2).md'), 'utf-8')).toBe('mine again')
  expect(readFileSync(join(root, 'notes', 'Barkeep (my copy).md'), 'utf-8')).toBe('mine')
  expect(readFileSync(file, 'utf-8')).toBe('theirs again')
  await app.close()
})

test('a wiki tab closes by its × and by Ctrl+W, and the window stays open', async () => {
  const { app, page } = await launch('dm', seedWiki)
  await treePage(page, 'Long').click()
  await treePage(page, 'Barkeep').click({ modifiers: ['Control'] })
  await treePage(page, 'Long').click({ button: 'middle' })
  await expect(wikiTabs(page)).toHaveText([/Long/, /Barkeep/, /Long/])
  await expect(page.locator('.wiki-tab.on')).toContainText('Long')
  await page.keyboard.press('Control+Shift+Tab')
  await expect(page.locator('.wiki-tab.on')).toContainText('Barkeep')
  await page.keyboard.press('Control+Tab')
  await page.keyboard.press('Control+Tab')
  await expect(wikiTabs(page).first()).toHaveClass(/on/)
  await wikiTabs(page).nth(1).dragTo(wikiTabs(page).first())
  await expect(wikiTabs(page)).toHaveText([/Barkeep/, /Long/, /Long/])
  await wikiTabs(page).first().getByRole('button', { name: 'Close tab' }).click()
  await expect(wikiTabs(page)).toHaveCount(2)
  await page.keyboard.press('Control+w')
  await expect(wikiTabs(page)).toHaveCount(1)
  // A key press as Windows sends it, which also reaches Electron's menu (its Close Window is Ctrl+W).
  await app.evaluate(({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows()[0].webContents
    contents.sendInputEvent({ type: 'keyDown', keyCode: 'W', modifiers: ['control'] })
    contents.sendInputEvent({ type: 'keyUp', keyCode: 'W', modifiers: ['control'] })
  })
  await expect(wikiTabs(page)).toHaveCount(0)
  await page.waitForTimeout(500)
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed()).length)).toBe(1)
  await expect(page.locator('.wiki')).toBeVisible()
  // In the popped-out window too.
  await treePage(page, 'Long').click()
  const opened = app.waitForEvent('window')
  await page.getByRole('button', { name: 'Pop out' }).click()
  const popup = await opened
  await expect(popup.locator('.wiki-tab')).toHaveCount(1)
  await popup.locator('.wiki-page').click()
  await popup.keyboard.press('Control+w')
  await expect(popup.locator('.wiki-tab')).toHaveCount(0)
  await expect(popup.locator('.wiki')).toBeVisible()
  await app.close()
})

test('a page renamed in a background tab is followed, and deleting it closes its tab', async () => {
  const { app, page } = await launch('dm', seedWiki)
  await treePage(page, 'Barkeep').click()
  await treePage(page, 'Long').click({ modifiers: ['Control'] })
  await treePage(page, 'Barkeep').click({ button: 'right' })
  await page.locator('.context-menu').getByRole('button', { name: 'Rename…' }).click()
  await page.locator('.modal input').fill('Bartender')
  await page.locator('.modal').getByRole('button', { name: 'OK' }).click()
  await expect(wikiTabs(page)).toHaveText([/Bartender/, /Long/])
  await expect(page.locator('.wiki-tab.on')).toContainText('Long')
  page.once('dialog', (d) => void d.accept())
  await treePage(page, 'Bartender').click({ button: 'right' })
  await page.locator('.context-menu').getByRole('button', { name: 'Delete' }).click()
  await expect(wikiTabs(page)).toHaveText([/Long/])
  await app.close()
})

test('a remembered page that is gone says so, and a damaged session opens an empty wiki', async () => {
  const { app, page, root } = await launch('dm', seedWiki)
  await treePage(page, 'Barkeep').click()
  await treePage(page, 'Long').click({ modifiers: ['Control'] })
  await app.close()
  rmSync(join(root, 'notes', 'Barkeep.md'))
  const again = await relaunch(root)
  await wikiTabs(again.page).first().click()
  await expect(again.page.locator('.wiki-missing')).toContainText('could not be read')
  await wikiTabs(again.page).nth(1).click()
  await expect(again.page.locator('.wiki-page')).toContainText('Line 299')
  await again.page.evaluate(() => localStorage.setItem(`wiki.session:${window.api.campaignId}`, '{damaged'))
  await again.page.reload()
  await expect(again.page.locator('.wiki')).toBeVisible()
  await expect(wikiTabs(again.page)).toHaveCount(0)
  await again.app.close()
})

test('text that cannot be saved when leaving a page is kept, and comes back when the page is opened again', async () => {
  const { app, page, root } = await launch('dm', (r) => { seedWiki(r); mkdirSync(join(r, 'notes', 'Locked')); writeFileSync(join(r, 'notes', 'Locked', 'Page.md'), 'on disk') })
  const locked = join(root, 'notes', 'Locked')
  const user = process.env.USERNAME
  await treePage(page, '▸ Locked').click()
  await treePage(page, 'Page').click()
  await treePage(page, 'Long').click({ modifiers: ['Control'] })
  await wikiTabs(page).first().click()
  await page.locator('.wiki-title').getByRole('button', { name: 'Edit' }).click()
  execSync(`icacls "${locked}" /deny "${user}:(AD,WD)"`) // nothing can be written in this folder now
  try {
    await page.locator('.wiki-editor').fill('kept')
    await expect(page.locator('.wiki-status')).toContainText('Not saved: EPERM') // the autosave failure is shown
    await wikiTabs(page).nth(1).click()
    await expect(page.locator('.wiki-status')).toContainText('Could not save')
  } finally {
    execSync(`icacls "${locked}" /remove:d "${user}"`)
  }
  expect(readFileSync(join(locked, 'Page.md'), 'utf-8')).toBe('on disk')
  await wikiTabs(page).first().click()
  await expect(page.locator('.wiki-editor')).toHaveValue('kept')
  await expect(page.locator('.conflict')).toBeVisible() // the file on disk is not overwritten without asking
  await page.locator('.conflict').getByRole('button', { name: 'Keep mine (overwrite)' }).click()
  await expect.poll(() => readFileSync(join(locked, 'Page.md'), 'utf-8')).toBe('kept')
  await app.close()
})

test('unsaved wiki text stays in its own campaign when a new campaign is made', async () => {
  const { app, page, root } = await launch('dm', seedWiki)
  const file = join(root, 'notes', 'Barkeep.md')
  const opened = app.waitForEvent('window')
  await page.getByRole('button', { name: 'Pop out' }).click()
  const popup = await opened
  await popup.locator('.wiki-tree').getByRole('button', { name: 'Barkeep', exact: true }).click()
  await popup.locator('.wiki-title').getByRole('button', { name: 'Edit' }).click()
  await popup.locator('.wiki-editor').fill('mine')
  writeFileSync(file, 'theirs')
  await expect(popup.locator('.conflict')).toBeVisible() // unsaved, and the file changed elsewhere
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByPlaceholder('Name', { exact: true }).fill('Second campaign')
  await page.getByRole('button', { name: 'New campaign' }).click()
  await page.waitForSelector('.campaign-select')
  await expect.poll(() => existsSync(join(root, 'notes', 'Barkeep (my copy).md')) && readFileSync(join(root, 'notes', 'Barkeep (my copy).md'), 'utf-8')).toBe('mine')
  expect(readFileSync(file, 'utf-8')).toBe('theirs')
  const campaigns = join(root, 'userdata', 'campaigns')
  const strays = existsSync(campaigns) ? readdirSync(campaigns, { recursive: true }).map(String).filter((f) => f.includes('Barkeep')) : []
  expect(strays).toEqual([])
  await app.close()
})

test('Publish this page publishes the text typed just before', async () => {
  const { app, page, root } = await launch('dm', (r) => { seedWiki(r); writeFileSync(join(r, 'notes', 'Rumours.md'), `# Rumours${NL}${NL}> [!share] Rumours${NL}> old words${NL}`) })
  await treePage(page, 'Rumours').click()
  await page.locator('.wiki-title').getByRole('button', { name: 'Edit' }).click()
  await page.locator('.wiki-editor').fill(`# Rumours${NL}${NL}> [!share] Rumours${NL}> new words${NL}`)
  await page.getByRole('button', { name: 'Publish this page' }).click()
  const published = () => readdirSync(join(root, 'party'), { recursive: true }).map(String).filter((f) => f.endsWith('.md'))
    .map((f) => readFileSync(join(root, 'party', f), 'utf-8')).join(NL)
  await expect.poll(published).toContain('new words')
  await app.close()
})

// Closing the app while the typed text needs a second step to be saved (the file changed on disk, so it
// goes to a copy; or the write is refused): the window may be gone before that step, so the text is kept on
// this PC at once, as the window starts to close, and dropped again once it is safely saved. In the main
// window and the pop-out (whose page lives in the main window, so the main window's close is the one that counts).
const unsavedEntry = (page: Page) => page.evaluate(() => localStorage.getItem(`wiki.unsaved:${window.api.campaignId}`) ?? '')
const startClosing = (page: Page) => page.evaluate(() => {
  window.dispatchEvent(new Event('beforeunload'))
  return localStorage.getItem(`wiki.unsaved:${window.api.campaignId}`) ?? '' // before any reply from the main process
})
for (const popped of [false, true]) {
  test(`text typed while its page changed on disk survives closing the app${popped ? ' (popped-out wiki)' : ''}`, async () => {
    const { app, page, root } = await launch('dm', seedWiki)
    const file = join(root, 'notes', 'Barkeep.md')
    const copy = join(root, 'notes', 'Barkeep (my copy).md')
    let wiki = page
    if (popped) {
      const opened = app.waitForEvent('window')
      await page.getByRole('button', { name: 'Pop out' }).click()
      wiki = await opened
    }
    await wiki.locator('.wiki-tree').getByRole('button', { name: 'Barkeep', exact: true }).click()
    await wiki.locator('.wiki-title').getByRole('button', { name: 'Edit' }).click()
    await wiki.locator('.wiki-editor').fill('mine')
    writeFileSync(file, 'theirs')
    await expect(wiki.locator('.conflict')).toBeVisible()
    expect(await startClosing(page)).toContain('mine')
    // The window did not close after all: the copy is made, and the kept text is dropped.
    await expect.poll(() => existsSync(copy) && readFileSync(copy, 'utf-8')).toBe('mine')
    await expect.poll(() => unsavedEntry(page)).not.toContain('mine')
    expect(readFileSync(file, 'utf-8')).toBe('theirs')
    // Text that came back from an earlier failed save, on screen and not yet chosen, is kept again too.
    await page.evaluate(() => localStorage.setItem(`wiki.unsaved:${window.api.campaignId}`, JSON.stringify([{ area: 'notes', path: 'Long.md', text: 'came back' }])))
    await wiki.locator('.wiki-tree').getByRole('button', { name: 'Long', exact: true }).click()
    await wiki.locator('.wiki-title').getByRole('button', { name: 'Edit' }).click()
    await expect(wiki.locator('.wiki-editor')).toHaveValue('came back')
    await expect(wiki.locator('.conflict')).toBeVisible()
    expect(await startClosing(page)).toContain('came back')
    await app.close()
    const again = await relaunch(root)
    if (!(await again.page.locator('.wiki').isVisible())) await again.page.getByRole('button', { name: 'Wiki' }).click()
    const longCopy = join(root, 'notes', 'Long (my copy).md')
    if (!(existsSync(longCopy) && readFileSync(longCopy, 'utf-8') === 'came back')) {
      await again.page.locator('.wiki-tree').getByRole('button', { name: 'Long', exact: true }).click()
      await expect(again.page.locator('.wiki-editor')).toHaveValue('came back')
    }
    await again.app.close()
  })
}

test('the search results and the right-hand panel keep their scroll across screens and restarts', async () => {
  const { app, page, root } = await launch('dm', (r) => {
    seedWiki(r)
    for (let i = 1; i <= 60; i++) writeFileSync(join(r, 'notes', `Npc ${i}.md`), `# Npc ${i}${NL}${NL}Drinks at [[Barkeep]].`)
  })
  const tree = page.locator('.wiki-tree')
  const side = page.locator('.wiki-side')
  await treePage(page, 'Barkeep').click()
  await expect(side).toContainText('Npc 60')
  await page.getByPlaceholder('Search pages and text…').fill('Npc')
  await expect(tree).toContainText('Npc 60')
  await tree.hover()
  await page.mouse.wheel(0, 600)
  await side.hover()
  await page.mouse.wheel(0, 600)
  await expect.poll(() => tree.evaluate((el) => el.scrollTop)).toBeGreaterThan(200)
  await expect.poll(() => side.evaluate((el) => el.scrollTop)).toBeGreaterThan(200)
  await page.waitForTimeout(500) // scrolling settles and is stored
  const treeTop = await tree.evaluate((el) => el.scrollTop)
  const sideTop = await side.evaluate((el) => el.scrollTop)
  await page.getByRole('button', { name: 'Encounters' }).click()
  await page.getByRole('button', { name: 'Wiki' }).click()
  await expect.poll(() => tree.evaluate((el) => el.scrollTop)).toBeCloseTo(treeTop, -1)
  await expect.poll(() => side.evaluate((el) => el.scrollTop)).toBeCloseTo(sideTop, -1)
  await app.close()
  const again = await relaunch(root)
  await expect.poll(() => again.page.locator('.wiki-tree').evaluate((el) => el.scrollTop)).toBeCloseTo(treeTop, -1)
  await expect.poll(() => again.page.locator('.wiki-side').evaluate((el) => el.scrollTop)).toBeCloseTo(sideTop, -1)
  await again.app.close()
})

test('a page deleted just after typing is not written again by the autosave', async () => {
  const { app, page, root } = await launch('dm', seedWiki)
  const file = join(root, 'notes', 'Barkeep.md')
  await treePage(page, 'Barkeep').click()
  await page.locator('.wiki-title').getByRole('button', { name: 'Edit' }).click()
  // A slow Recycle Bin: the page is gone at once, but the answer comes after the autosave's second.
  await app.evaluate(({ ipcMain, shell }, file) => {
    ipcMain.removeHandler('wikiTrash')
    ipcMain.handle('wikiTrash', async () => { await shell.trashItem(file); await new Promise((r) => setTimeout(r, 1500)) })
  }, file)
  await page.locator('.wiki-editor').fill('typed')
  page.once('dialog', (d) => void d.accept())
  await page.locator('.wiki-bar').getByRole('button', { name: 'Delete' }).click()
  await expect(wikiTabs(page)).toHaveCount(0)
  await page.waitForTimeout(500)
  expect(existsSync(file)).toBe(false)
  await app.close()
})

test('the DM opens the table, stocks the stash, queues a gift and writes a hidden quest', async () => {
  const rogue = { schemaVersion: 1, id: 'e2erogue', name: 'Test Rogue', manualValues: { classes: [{ name: 'Rogue', subclass: '', level: 3, hitDie: 8 }], maxHp: 21 } }
  const { app, page, root } = await launch('dm', (r) => writeFileSync(join(r, 'characters', 'test-rogue-e2erog.json'), JSON.stringify(rogue)))
  page.on('dialog', (d) => void d.accept())
  await page.getByRole('button', { name: 'Encounters' }).click()
  await page.getByRole('button', { name: 'Live table', exact: true }).click()
  await page.getByRole('button', { name: 'Open the table' }).click()
  await expect(page.locator('.live-code')).toHaveText(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/)
  await expect(page.locator('.live-address')).toHaveText(/^127\.0\.0\.1:\d+$/)

  const stash = page.locator('.live-stash')
  await stash.getByLabel('Item name').fill('Test lantern')
  await stash.getByLabel('Quantity').fill('2')
  await stash.getByRole('button', { name: 'Add to stash' }).dblclick()
  await expect(stash.locator('li')).toHaveCount(1)
  await expect(stash.locator('li')).toContainText('Test lantern ×2')
  await stash.getByLabel('What to add').selectOption('coins')
  await stash.getByLabel('GP').fill('7')
  await stash.getByRole('button', { name: 'Add to stash' }).click()
  await expect(stash.locator('.live-coins')).toHaveText('7 gp')

  const send = page.locator('.live-send')
  await send.getByLabel('To', { exact: true }).selectOption({ label: 'Test Rogue' })
  await send.getByLabel('What to send').selectOption('coins')
  await send.getByLabel('GP').fill('10')
  await send.getByRole('button', { name: 'Send' }).dblclick()
  const gift = page.locator('.live-gifts li')
  await expect(gift).toHaveCount(1) // the double click sent one
  await expect(gift).toContainText('Test Rogue')
  await expect(gift).toContainText('10 gp')
  await expect(gift).toContainText('waiting')
  await page.screenshot({ path: 'test-results/live.png', fullPage: true })
  await gift.getByRole('button', { name: 'Forget' }).click()
  await expect(gift).toHaveCount(0)

  await page.getByRole('button', { name: 'Story', exact: true }).click()
  await page.getByRole('button', { name: 'New quest…' }).click()
  await page.getByLabel('Quest title').fill('Find the bell')
  await page.getByLabel('Quest title').press('Enter')
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Find the bell')
  await expect(page.getByLabel('Revealed')).not.toBeChecked()
  await page.getByLabel('What the players know').fill('The bell is lost')
  await page.screenshot({ path: 'test-results/story.png' })
  // Switching sub-tab at once keeps the text.
  await page.getByRole('button', { name: 'Live table', exact: true }).click()
  await page.getByRole('button', { name: 'Story', exact: true }).click()
  await expect(page.getByLabel('What the players know')).toHaveValue('The bell is lost')
  // And closing the app straight after typing, with the box still focused.
  await page.getByLabel('DM notes (never sent)').fill('It is in the well')
  await app.close()
  expect(existsSync(join(root, 'userdata', 'live', 'main.json'))).toBe(true)

  const again = await relaunch(root)
  await expect(again.page.getByLabel('What the players know')).toHaveValue('The bell is lost') // the DM reopens on Story
  await expect(again.page.getByLabel('DM notes (never sent)')).toHaveValue('It is in the well')
  await expect(again.page.getByLabel('Revealed')).not.toBeChecked()
  await again.page.getByRole('button', { name: 'Live table', exact: true }).click()
  await expect(again.page.getByRole('button', { name: 'Open the table' })).toBeVisible()
  await expect(again.page.locator('.live-code')).toHaveCount(0)
  await expect(again.page.locator('.live-stash li')).toContainText('Test lantern ×2')
  await expect(again.page.locator('.live-coins')).toHaveText('7 gp')
  await again.app.close()
})

// The DM's build against the players' build, both on 127.0.0.1. Test Rogue is in both folders, Test Bard in the DM's only.
const liveRogue = { schemaVersion: 1, id: 'e2erogue', name: 'Test Rogue', manualValues: { classes: [{ name: 'Rogue', subclass: '', level: 3, hitDie: 8 }], maxHp: 21 }, coins: { cp: 0, sp: 0, ep: 0, gp: 5, pp: 0 } }
const liveBard = { schemaVersion: 1, id: 'e2ebard1', name: 'Test Bard', manualValues: { classes: [{ name: 'Bard', subclass: '', level: 3, hitDie: 8 }], maxHp: 18 } }
const ROGUE_FILE = 'test-rogue-e2erog.json'

async function openTable(page: Page): Promise<{ address: string; code: string }> {
  await page.getByRole('button', { name: 'Live table', exact: true }).click()
  await page.getByRole('button', { name: 'Open the table' }).click()
  const code = (await page.locator('.live-code').textContent())!
  const address = (await page.locator('.live-address').first().textContent())!
  return { address, code }
}

async function liveTable() {
  const dm = await launch('dm', (r) => {
    writeFileSync(join(r, 'characters', ROGUE_FILE), JSON.stringify(liveRogue))
    writeFileSync(join(r, 'characters', 'test-bard-e2ebar.json'), JSON.stringify(liveBard))
  })
  dm.page.on('dialog', (d) => void d.accept())
  await dm.page.getByRole('button', { name: 'Encounters' }).click()
  const table = await openTable(dm.page)
  const player = await launch('player', (r) => writeFileSync(join(r, 'characters', ROGUE_FILE), JSON.stringify(liveRogue)), 'Test Rogue', playerBuild())
  await player.page.getByRole('tab', { name: 'Party' }).click()
  return { dm, player, ...table }
}

async function joinAs(page: Page, address: string, code: string): Promise<void> {
  await page.getByLabel('Address').fill(address)
  await page.getByLabel('Code').fill(code)
  await page.getByRole('button', { name: 'Join' }).click()
  await expect(page.locator('.live-status')).toHaveText('Connected as Test Rogue')
}

const rogueRow = (page: Page) => page.locator('.live-party li', { hasText: 'Test Rogue' })
const ropeRows = (page: Page) => page.locator('table.inventory input[placeholder="Item name"]').evaluateAll((all) => all.filter((i) => (i as HTMLInputElement).value === 'Test rope').length)

test('a player joins with the code; a wrong code is refused', async () => {
  test.setTimeout(180_000)
  const { dm, player, address, code } = await liveTable()
  await player.page.getByLabel('Address').fill(address)
  await player.page.getByLabel('Code').fill('ZZZZ-ZZZZ')
  await player.page.getByRole('button', { name: 'Join' }).click()
  await expect(player.page.getByRole('alert')).toHaveText('Wrong code')
  await joinAs(player.page, address, code.toLowerCase())
  await expect(rogueRow(dm.page)).toContainText('connected from 127.0.0.1')
  await player.page.screenshot({ path: 'test-results/party.png', fullPage: true })
  await player.app.close()
  await dm.app.close()
})

test("the DM's item, gold and condition reach the sheet once, and typed edits stay", async () => {
  test.setTimeout(180_000)
  const { dm, player, address, code } = await liveTable()
  await joinAs(player.page, address, code)
  await player.page.getByRole('tab', { name: 'Notes' }).click()
  await player.page.locator('textarea.notes').first().fill('Typed just before the gifts')

  const send = dm.page.locator('.live-send')
  await send.getByLabel('To', { exact: true }).selectOption({ label: 'Test Rogue' })
  await send.getByLabel('Item name').fill('Test rope')
  await send.getByLabel('Notes').fill('Fifty feet')
  await send.getByRole('button', { name: 'Send' }).click()
  await send.getByLabel('What to send').selectOption('coins')
  await send.getByLabel('GP').fill('10')
  await send.getByRole('button', { name: 'Send' }).click()
  await send.getByLabel('What to send').selectOption('condition')
  await send.locator('.gift-form .play-controls select').selectOption('Poisoned')
  await send.getByRole('button', { name: 'Send' }).click()
  await expect(dm.page.locator('.live-gifts li', { hasText: 'delivered' })).toHaveCount(3)

  await expect(player.page.locator('textarea.notes').first()).toHaveValue('Typed just before the gifts')
  await expect(player.page.locator('.tag', { hasText: 'Poisoned' })).toBeVisible()
  await player.page.getByRole('tab', { name: 'Inventory' }).click()
  await expect.poll(() => ropeRows(player.page)).toBe(1)
  await expect(player.page.locator('.coins label', { hasText: 'GP' }).locator('input')).toHaveValue('15')
  const saved = () => JSON.parse(readFileSync(join(player.root, 'characters', ROGUE_FILE), 'utf8'))
  await expect.poll(() => saved().notes.general).toBe('Typed just before the gifts')
  const file = saved()
  expect(file.inventory.filter((i: { name: string; notes: string }) => i.name === 'Test rope' && i.notes === 'Fifty feet')).toHaveLength(1)
  expect(file.liveGifts).toHaveLength(3)
  expect(file.coins.gp).toBe(15)

  await player.page.getByRole('tab', { name: 'Party' }).click()
  await player.page.getByRole('button', { name: 'Leave' }).click()
  await expect(player.page.locator('.live-status')).toHaveText('Not connected: You left the table.')
  await joinAs(player.page, address, code)
  await player.page.waitForTimeout(1000)
  await player.page.getByRole('tab', { name: 'Inventory' }).click()
  expect(await ropeRows(player.page)).toBe(1)
  expect(saved().inventory.filter((i: { name: string }) => i.name === 'Test rope')).toHaveLength(1)
  await player.app.close()
  await dm.app.close()
})

test('party loot is split and taken', async () => {
  test.setTimeout(180_000)
  const { dm, player, address, code } = await liveTable()
  await joinAs(player.page, address, code)
  await expect(rogueRow(dm.page)).toContainText('connected from')
  const stash = dm.page.locator('.live-stash')
  await stash.getByLabel('Item name').fill('Test lantern')
  await stash.getByRole('button', { name: 'Add to stash' }).click()
  await stash.getByLabel('What to add').selectOption('coins')
  await stash.getByLabel('GP').fill('7')
  await stash.getByRole('button', { name: 'Add to stash' }).click()
  await expect(stash.locator('.live-coins')).toHaveText('7 gp')
  await expect(stash.getByLabel('Test Rogue')).toBeChecked()
  await stash.getByLabel('Test Bard').check()
  await stash.getByRole('button', { name: 'Split coins' }).click()
  await expect(stash.locator('.live-coins')).toHaveText('1 gp')
  await player.page.getByRole('tab', { name: 'Inventory' }).click()
  await expect(player.page.locator('.coins label', { hasText: 'GP' }).locator('input')).toHaveValue('8')

  await player.page.getByRole('tab', { name: 'Party' }).click()
  const playerStash = player.page.locator('.party-stash li', { hasText: 'Test lantern' })
  await playerStash.getByRole('button', { name: 'Take' }).click()
  await expect(playerStash).toHaveCount(0)
  await expect(stash.locator('li', { hasText: 'Test lantern' })).toHaveCount(0)
  await player.page.getByRole('tab', { name: 'Inventory' }).click()
  await expect.poll(() => player.page.locator('table.inventory input[placeholder="Item name"]').evaluateAll((all) => all.some((i) => (i as HTMLInputElement).value === 'Test lantern'))).toBe(true)
  await player.app.close()
  await dm.app.close()
})

test('players see revealed quests and NPCs only', async () => {
  test.setTimeout(180_000)
  const { dm, player, address, code } = await liveTable()
  await joinAs(player.page, address, code)
  const page = dm.page
  await page.getByRole('button', { name: 'Story', exact: true }).click()
  const add = async (button: string, label: string, name: string) => {
    await page.getByRole('button', { name: button }).click()
    await page.getByLabel(label).fill(name)
    await page.getByLabel(label).press('Enter')
  }
  await add('New quest…', 'Quest title', 'Test hidden quest')
  await add('New NPC…', 'NPC name', 'Test hidden NPC')
  await page.getByLabel('What the players know').fill('Hidden NPC text')
  await add('New quest…', 'Quest title', 'Test bell quest')
  await page.getByLabel('DM notes (never sent)').fill('SECRET-SENTINEL')
  await page.getByLabel('DM notes (never sent)').blur()
  await page.getByLabel('Revealed').check()
  await page.getByLabel('What the players know').fill('Ring the test bell at noon')
  await page.getByLabel('What the players know').blur()

  const quests = player.page.locator('.party-quests')
  await expect(quests).toContainText('Test bell quest')
  await expect(quests).toContainText('Ring the test bell at noon')
  const html = await player.page.content()
  for (const secret of ['SECRET-SENTINEL', 'Test hidden quest', 'Test hidden NPC', 'Hidden NPC text']) expect(html).not.toContain(secret)

  await page.getByLabel('Revealed').uncheck()
  await expect(quests).not.toContainText('Test bell quest', { timeout: 5_000 })
  await player.app.close()
  await dm.app.close()
})

test('the link stays on the Wiki and ends when another character is opened, or the DM closes the table', async () => {
  test.setTimeout(180_000)
  const { dm, player, address, code } = await liveTable()
  await joinAs(player.page, address, code)
  await player.page.getByRole('button', { name: 'Wiki' }).click()
  await expect(player.page.locator('.sheet')).toHaveCount(0)
  await player.page.waitForTimeout(500)
  await player.page.getByRole('button', { name: 'Wiki' }).click()
  await player.page.getByRole('tab', { name: 'Party' }).click()
  await expect(player.page.locator('.live-status')).toHaveText('Connected as Test Rogue')
  await expect(rogueRow(dm.page)).toContainText('connected from')

  await player.page.getByRole('button', { name: 'Characters' }).click()
  await player.page.getByRole('button', { name: 'Blank sheet' }).click()
  await expect(rogueRow(dm.page)).toContainText('not connected')
  await player.page.getByRole('button', { name: 'Characters' }).click()
  await player.page.locator('.picker-list li', { hasText: 'Test Rogue' }).getByRole('button', { name: 'Open' }).click()
  await player.page.getByRole('tab', { name: 'Party' }).click()
  await joinAs(player.page, address, code)

  await dm.page.getByRole('button', { name: 'Close the table' }).click()
  await expect(player.page.locator('.live-status')).toHaveText('Not connected: The DM closed the table.')
  await expect(player.page.getByText(/^Last seen .*; not connected$/)).toBeVisible()

  // Switching away from the DM role closes the table too.
  const again = await openTable(dm.page)
  await joinAs(player.page, again.address, again.code)
  await dm.page.getByRole('button', { name: 'Settings' }).click()
  await dm.page.getByLabel('Player').click() // the setting is saved before the radio changes
  await expect(player.page.locator('.live-status')).toHaveText('Not connected: The DM closed the table.')
  await player.app.close()
  await dm.app.close()
})

// A stage 4a player (protocol 1) is told to update, whatever the code.
test('a stage 4a player is refused', async () => {
  const { app, page } = await launch('dm', seedRogue)
  await page.getByRole('button', { name: 'Encounters' }).click()
  const { address } = await openTable(page)
  const [host, port] = address.split(':')
  const reply = await new Promise<{ status: number; body: string }>((resolve, reject) => {
    const body = JSON.stringify({ protocol: 1, code: 'AAAA-AAAA', characterId: 'e2emaprogue' })
    const req = httpRequest({ host, port: Number(port), path: '/v1/join', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } }, (res) => {
      let text = ''
      res.on('data', (c) => (text += c))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: text }))
    })
    req.on('error', reject)
    req.end(body)
  })
  expect(reply.status).toBe(400)
  expect(reply.body).toContain('Update Heroes Toolbox / DMs Toolbox so both match.')
  await app.close()
})

// A 1000 x 600 test picture: left half red, right half blue.
const redBluePng = (app: ElectronApplication) => app.evaluate(({ nativeImage }) => {
  const b = Buffer.alloc(1000 * 600 * 4)
  for (let i = 0; i < 1000 * 600; i++) { const x = i % 1000; b.set(x < 500 ? [0, 0, 255, 255] : [255, 0, 0, 255], i * 4) } // BGRA
  return [...nativeImage.createFromBitmap(b, { width: 1000, height: 600 }).toPNG()]
})
// The picture the player page shows, read back at the middle of a grid cell (20 px cells on a 1000 x 600 map).
const playerPixel = (page: Page, col: number, row: number) => page.locator('.player-map img').evaluate((el, [c, r]) => {
  const img = el as HTMLImageElement
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth; canvas.height = img.naturalHeight
  const g = canvas.getContext('2d')!
  g.drawImage(img, 0, 0)
  return [...g.getImageData(Math.floor(((c + 0.5) * 20 * img.naturalWidth) / 1000), Math.floor(((r + 0.5) * 20 * img.naturalHeight) / 600), 1, 1).data]
}, [col, row])
const rogueCell = (root: string) => { const t = prepOf(root).maps[0].tokens.find((x: { label: string }) => x.label === 'Test Rogue'); return [t.col, t.row] }

test('a player sees only the revealed part of a shared map and moves their own token', async () => {
  test.setTimeout(240_000)
  const dm = await launch('dm', (r) => { writeFileSync(join(r, 'characters', ROGUE_FILE), JSON.stringify(liveRogue)) })
  const file = join(dm.root, 'cellar.png')
  writeFileSync(file, Buffer.from(await redBluePng(dm.app)))
  await pickFile(dm.app, file)
  await openMaps(dm.page)
  await dm.page.getByRole('button', { name: 'New map…' }).click()
  await dm.page.getByLabel('Map name').fill('Test cellar')
  await dm.page.getByLabel('Map name').press('Enter')
  await expect(dm.page.locator('.maps-list .link-row', { hasText: 'Test cellar' })).toBeVisible()
  await expect(dm.page.getByLabel('Cell size')).toHaveValue('20')
  await expect(async () => {
    await dm.page.getByRole('button', { name: 'Add party' }).click()
    await expect(dm.page.locator('.token-list .link-row', { hasText: 'Test Rogue' })).toBeVisible({ timeout: 500 })
  }).toPass()
  await dm.page.getByRole('button', { name: 'Add token' }).click()
  await dm.page.getByLabel('Label', { exact: true }).fill('SECRET-CRATE')
  await dm.page.getByLabel('Hidden').check()
  await expect(dm.page.locator('.token-list .link-row', { hasText: 'SECRET-CRATE' })).toContainText('hidden')
  await dm.page.getByRole('button', { name: 'Reveal', exact: true }).click()
  await dragCells(dm.page, [0, 0], [24, 29])
  const shared = dm.page.getByLabel('Shared with players')
  await shared.check()
  const moveBox = dm.page.getByLabel('Players can move their tokens')
  await expect(moveBox).toBeEnabled()
  await moveBox.check()
  await dm.page.getByRole('button', { name: 'Move', exact: true }).click()
  expect(rogueCell(dm.root)).toEqual([0, 0])

  const { address, code } = await openTable(dm.page)
  const player = await launch('player', (r) => writeFileSync(join(r, 'characters', ROGUE_FILE), JSON.stringify(liveRogue)), 'Test Rogue', playerBuild())
  await player.page.getByRole('tab', { name: 'Party' }).click()
  await joinAs(player.page, address, code)
  const map = player.page.locator('.party-map')

  await expect(map.locator('img')).toBeVisible()

  const sees = async (col: number, row: number) => (await expect.poll(() => playerPixel(player.page, col, row)).toBeTruthy(), await playerPixel(player.page, col, row))
  await expect.poll(async () => (await sees(5, 5))[0]).toBeGreaterThan(200)
  for (const [c, r] of [[5, 5], [12, 20]]) { const p = await sees(c, r); expect(p[0]).toBeGreaterThan(200); expect(p[2]).toBeLessThan(60) }
  for (const [c, r] of [[30, 5], [45, 25]]) expect((await sees(c, r)).slice(0, 3).every((v) => v < 40)).toBe(true)
  for (let c = 25; c < 50; c += 4) for (let r = 0; r < 30; r += 7) expect((await sees(c, r))[2]).toBeLessThanOrEqual(100)
  const text = await player.page.locator('body').innerText()
  expect(text).not.toContain('SECRET-CRATE')
  expect(text).not.toContain('Test cellar')
  expect(await player.page.content()).not.toContain('SECRET-CRATE')

  // The Rogue is at (0,0); two cells right.
  await dragCells(player.page, [0, 0], [2, 0])
  await expect.poll(() => rogueCell(dm.root), { timeout: 5000 }).toEqual([2, 0])
  await expect(player.page.locator('.map-own-ring')).toHaveCount(1)
  await expect(async () => {
    const ring = (await player.page.locator('.map-own-ring').boundingBox())!
    const want = await cellAt(player.page, 2, 0)
    expect(Math.abs(ring.x + ring.width / 2 - want.x)).toBeLessThan(6)
  }).toPass()

  await dragCells(player.page, [2, 0], [30, 0])
  await expect(player.page.getByRole('alert').filter({ hasText: 'You cannot move into the fog' })).toBeVisible()
  expect(rogueCell(dm.root)).toEqual([2, 0])

  await openMaps(dm.page)
  await moveBox.uncheck()
  await expect(async () => {
    await dragCells(player.page, [2, 0], [4, 0])
    await expect(player.page.getByRole('alert').filter({ hasText: 'The DM has locked movement' })).toBeVisible({ timeout: 500 })
  }).toPass()
  expect(rogueCell(dm.root)).toEqual([2, 0])

  await dm.page.getByRole('button', { name: 'Reveal', exact: true }).click()
  await dragCells(dm.page, [25, 0], [49, 29])
  await expect.poll(async () => (await sees(30, 5))[2], { timeout: 10_000 }).toBeGreaterThan(200)

  await shared.uncheck()
  await expect(map).toHaveCount(0)
  await player.app.close()
  await dm.app.close()
})
