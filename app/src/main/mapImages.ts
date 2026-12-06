// Map pictures the DM picks are checked from their own header bytes (type, size) before anything else
// reads them, then copied to <userData>/map-images/<campaignId>/<sha256>.<type>. Pages load them by that
// name only, through map-image://img/<name>.

import { app } from 'electron'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, promises as fs } from 'node:fs'
import { join } from 'node:path'
import { IMAGE_ID, type MapImageRef } from '../shared/rules/maps'
import { activeCampaignId } from './settings'

export const IMAGE_LIMITS = { bytes: 40 * 1024 * 1024, side: 10000, pixels: 50_000_000 }

type ImageType = 'png' | 'jpg' | 'webp'

export function imageInfo(buf: Uint8Array): { type: ImageType; width: number; height: number } | null {
  // Every read checks the length, so a cut-off header gives null rather than a made-up size.
  const has = (end: number) => end <= buf.length
  const be16 = (i: number) => (buf[i] << 8) | buf[i + 1]
  const be32 = (i: number) => (buf[i] * 0x1000000) + ((buf[i + 1] << 16) | (buf[i + 2] << 8) | buf[i + 3])
  const le16 = (i: number) => buf[i] | (buf[i + 1] << 8)
  const le24 = (i: number) => buf[i] | (buf[i + 1] << 8) | (buf[i + 2] << 16)
  const text = (i: number, s: string) => has(i + s.length) && [...s].every((c, k) => buf[i + k] === c.charCodeAt(0))
  const sized = (type: ImageType, width: number, height: number) => (width > 0 && height > 0 ? { type, width, height } : null)

  // Only the size a decoder would use: PNG's first chunk must be IHDR, JPEG's first SOF wins, WebP's first chunk.
  if (has(24) && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, k) => buf[k] === b) && be32(8) === 13 && text(12, 'IHDR')) return sized('png', be32(16), be32(20))

  if (has(2) && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2
    while (has(i + 2)) {
      if (buf[i] !== 0xff) return null
      const marker = buf[i + 1]
      if (marker === 0xff) { i++; continue } // fill byte
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue } // TEM, RSTn: no length
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return has(i + 9) ? sized('jpg', be16(i + 7), be16(i + 5)) : null
      if (marker < 0xc0 || marker === 0xd8 || marker === 0xd9 || marker === 0xda) return null // not a segment, or the picture data before any size
      if (!has(i + 4)) return null
      const length = be16(i + 2)
      if (length < 2) return null
      i += 2 + length
    }
    return null
  }

  if (text(0, 'RIFF') && text(8, 'WEBP')) {
    if (text(12, 'VP8 ') && has(30) && buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) return sized('webp', le16(26) & 0x3fff, le16(28) & 0x3fff)
    if (text(12, 'VP8L') && has(25) && buf[20] === 0x2f) {
      const [b0, b1, b2, b3] = [buf[21], buf[22], buf[23], buf[24]]
      return sized('webp', 1 + (b0 | ((b1 & 0x3f) << 8)), 1 + ((b1 >> 6) | (b2 << 2) | ((b3 & 0x0f) << 10)))
    }
    if (text(12, 'VP8X') && has(30)) return sized('webp', 1 + le24(24), 1 + le24(27))
  }
  return null
}

export function checkImage(buf: Uint8Array): { ok: true; type: ImageType; width: number; height: number } | { ok: false; error: string } {
  const info = imageInfo(buf)
  if (!info) return { ok: false, error: 'Only PNG, JPEG and WebP pictures can be used.' }
  if (info.width > IMAGE_LIMITS.side || info.height > IMAGE_LIMITS.side) return { ok: false, error: 'The picture is wider or taller than 10,000 pixels: make it smaller first.' }
  if (info.width * info.height > IMAGE_LIMITS.pixels) return { ok: false, error: 'The picture has more than 50 megapixels: make it smaller first.' }
  return { ok: true, ...info }
}

const TOO_LARGE = 'The file is larger than 40 MB: make it smaller first.'

// source must come from the DM's own open-file dialog; it is never stored or sent to a page.
export async function importImage(source: string, folder: string): Promise<MapImageRef | { error: string }> {
  if ((await fs.stat(source)).size > IMAGE_LIMITS.bytes) return { error: TOO_LARGE }
  const buf = await fs.readFile(source)
  if (buf.length > IMAGE_LIMITS.bytes) return { error: TOO_LARGE } // it grew after the check
  const check = checkImage(buf)
  if (!check.ok) return { error: check.error }
  const id = `${createHash('sha256').update(buf).digest('hex')}.${check.type}`
  const target = join(folder, id)
  if (!existsSync(target)) {
    await fs.mkdir(folder, { recursive: true })
    await writeVia(target, (tmp) => fs.writeFile(tmp, buf))
  }
  return { id, width: check.width, height: check.height }
}

// A half-written copy never has the real name, and its own temp name, so two copies at once do not collide.
async function writeVia(target: string, write: (tmp: string) => Promise<void>): Promise<void> {
  const tmp = `${target}.${process.pid}-${Date.now()}-${randomBytes(4).toString('hex')}.tmp`
  try {
    await write(tmp)
    await fs.rename(tmp, target)
  } catch (e) {
    await fs.rm(tmp, { force: true })
    throw e
  }
}

// Pictures never change (they are named by their content), so a backup copies only the ones it lacks
// into <into>/<campaign>/ and never deletes. Returns how many it copied.
export async function copyMapImages(root: string, into: string): Promise<number> {
  let copied = 0
  const campaigns = existsSync(root) ? await fs.readdir(root, { withFileTypes: true }) : []
  for (const c of campaigns.filter((e) => e.isDirectory())) {
    for (const e of await fs.readdir(join(root, c.name), { withFileTypes: true })) {
      const target = join(into, c.name, e.name)
      if (!e.isFile() || !IMAGE_ID.test(e.name) || existsSync(target)) continue
      await fs.mkdir(join(into, c.name), { recursive: true })
      await writeVia(target, (tmp) => fs.copyFile(join(root, c.name, e.name), tmp))
      copied++
    }
  }
  return copied
}

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }

// map-image://img/<name>: 403 unless the whole decoded name is a hash name, 404 unless it is a plain file
// (a link or folder is never followed). The type comes from the stored name, and the page may not sniff another.
export async function serveMapImage(url: string, folder: string): Promise<Response> {
  try {
    const u = new URL(url)
    const file = u.hostname === 'img' ? mapImagePath(folder, decodeURIComponent(u.pathname.slice(1))) : null
    if (!file) return new Response('Not allowed', { status: 403 })
    if (!(await fs.lstat(file)).isFile()) return new Response('Not found', { status: 404 })
    return new Response(await fs.readFile(file), { headers: { 'Content-Type': MIME[file.slice(file.lastIndexOf('.') + 1)], 'X-Content-Type-Options': 'nosniff', 'Access-Control-Allow-Origin': '*' } })
  } catch {
    return new Response('Not found', { status: 404 })
  }
}

// The name is checked whole, so no "..", slash, backslash or drive letter can reach the path.
export const mapImagePath = (folder: string, name: string): string | null => (IMAGE_ID.test(name) ? join(folder, name) : null)

export const mapImagesRoot = (): string => join(app.getPath('userData'), 'map-images')
export const mapImageFolder = (): string => join(mapImagesRoot(), activeCampaignId())
