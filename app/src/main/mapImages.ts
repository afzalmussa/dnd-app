// Map pictures the DM picks are checked from their own header bytes (type, size) before anything else
// reads them, then copied to <userData>/map-images/<campaignId>/<sha256>.<type>. Pages load them by that
// name only, through map-image://img/<name>.

import { app } from 'electron'
import { createHash } from 'node:crypto'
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

  if (has(24) && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, k) => buf[k] === b) && text(12, 'IHDR')) return sized('png', be32(16), be32(20))

  if (has(2) && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2
    while (has(i + 4)) {
      if (buf[i] !== 0xff) return null
      const marker = buf[i + 1]
      if (marker === 0xff) { i++; continue } // fill byte
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return has(i + 9) ? sized('jpg', be16(i + 7), be16(i + 5)) : null
      const length = be16(i + 2)
      if (length < 2) return null
      i += 2 + length
    }
    return null
  }

  if (text(0, 'RIFF') && text(8, 'WEBP')) {
    if (text(12, 'VP8 ') && has(30)) return sized('webp', le16(26) & 0x3fff, le16(28) & 0x3fff)
    if (text(12, 'VP8L') && has(25)) {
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
    await fs.writeFile(`${target}.tmp`, buf)
    await fs.rename(`${target}.tmp`, target) // a half-written copy never has the real name
  }
  return { id, width: check.width, height: check.height }
}

// The name is checked whole, so no "..", slash, backslash or drive letter can reach the path.
export const mapImagePath = (folder: string, name: string): string | null => (IMAGE_ID.test(name) ? join(folder, name) : null)

export const mapImagesRoot = (): string => join(app.getPath('userData'), 'map-images')
export const mapImageFolder = (): string => join(mapImagesRoot(), activeCampaignId())
