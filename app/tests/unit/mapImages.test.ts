// Map pictures: the type and size come from the file's own header bytes; files are copied in under their hash.
import { closeSync, ftruncateSync, mkdtempSync, openSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { checkImage, imageInfo, importImage, mapImagePath, serveMapImage } from '../../src/main/mapImages'

const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
const be16 = (n: number) => [(n >> 8) & 255, n & 255]
const le16 = (n: number) => [n & 255, (n >> 8) & 255]
const le24 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255]
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))

const png = (w: number, h: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...be32(13), ...ascii('IHDR'), ...be32(w), ...be32(h), 8, 6, 0, 0, 0, 0, 0, 0, 0])
const jpg = (w: number, h: number) => new Uint8Array([
  0xff, 0xd8,
  0xff, 0xe0, ...be16(16), ...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, // APP0
  0xff, 0xc0, ...be16(17), 8, ...be16(h), ...be16(w), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1 // SOF0
])
const riff = (chunk: string, body: number[]) => new Uint8Array([...ascii('RIFF'), ...le24(100), 0, ...ascii('WEBP'), ...ascii(chunk), ...le24(50), 0, ...body])
const webpLossy = (w: number, h: number) => riff('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, ...le16(w), ...le16(h)])
const webpLossless = (w: number, h: number) => {
  const a = w - 1, b = h - 1
  return riff('VP8L', [0x2f, a & 255, ((a >> 8) & 0x3f) | ((b & 3) << 6), (b >> 2) & 255, (b >> 10) & 0x0f])
}
const webpExtended = (w: number, h: number) => riff('VP8X', [0, 0, 0, 0, ...le24(w - 1), ...le24(h - 1)])

describe('imageInfo', () => {
  it('reads PNG, JPEG and WebP sizes from the header', () => {
    expect(imageInfo(png(1000, 600))).toEqual({ type: 'png', width: 1000, height: 600 })
    expect(imageInfo(jpg(640, 480))).toEqual({ type: 'jpg', width: 640, height: 480 })
    expect(imageInfo(webpLossy(300, 200))).toEqual({ type: 'webp', width: 300, height: 200 })
    expect(imageInfo(webpLossless(1234, 5678))).toEqual({ type: 'webp', width: 1234, height: 5678 })
    expect(imageInfo(webpExtended(9000, 70))).toEqual({ type: 'webp', width: 9000, height: 70 })
  })
  it('gives null for anything else', () => {
    expect(imageInfo(new Uint8Array([...ascii('GIF89a'), 10, 0, 10, 0, 0, 0, 0]))).toBeNull()
    expect(imageInfo(new Uint8Array(ascii('hello')))).toBeNull()
    expect(imageInfo(new Uint8Array())).toBeNull()
    expect(imageInfo(png(1000, 600).slice(0, 20))).toBeNull()
    expect(imageInfo(png(0, 600))).toBeNull()
    expect(imageInfo(jpg(640, 480).slice(0, 25))).toBeNull()
  })
  it('takes the first size a decoder would use', () => {
    const sof = (w: number, h: number) => [0xff, 0xc0, ...be16(17), 8, ...be16(h), ...be16(w), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]
    // TEM has no length: read as one, it would skip the real size and find the decoy.
    const crafted = new Uint8Array([0xff, 0xd8, 0xff, 0x01, ...sof(60000, 60000), ...sof(100, 100)])
    expect(imageInfo(crafted)).toEqual({ type: 'jpg', width: 60000, height: 60000 })
    expect(checkImage(crafted)).toMatchObject({ ok: false })
    expect(imageInfo(new Uint8Array([0xff, 0xd8, 0xff, 0xd0, 0xff, 0xff, ...sof(7, 9)]))).toEqual({ type: 'jpg', width: 7, height: 9 })
    for (const marker of [0x00, 0xd9, 0xda, 0x02, 0xbf, 0xd8]) {
      expect(imageInfo(new Uint8Array([0xff, 0xd8, 0xff, marker, 0, 4, 0, 0, ...sof(7, 9)]))).toBeNull()
    }
    const longIhdr = png(10, 10); longIhdr[11] = 14
    expect(imageInfo(longIhdr)).toBeNull()
    const lossy = webpLossy(10, 10); lossy[23] = 0
    expect(imageInfo(lossy)).toBeNull()
    const lossless = webpLossless(10, 10); lossless[20] = 0
    expect(imageInfo(lossless)).toBeNull()
  })
})

describe('checkImage', () => {
  it('refuses a side over 10,000 pixels or more than 50 megapixels', () => {
    expect(checkImage(png(10001, 10))).toEqual({ ok: false, error: 'The picture is wider or taller than 10,000 pixels: make it smaller first.' })
    expect(checkImage(png(8000, 7000))).toEqual({ ok: false, error: 'The picture has more than 50 megapixels: make it smaller first.' })
    expect(checkImage(png(10000, 5000))).toEqual({ ok: true, type: 'png', width: 10000, height: 5000 })
    expect(checkImage(new Uint8Array(ascii('hello')))).toEqual({ ok: false, error: 'Only PNG, JPEG and WebP pictures can be used.' })
  })
})

describe('importImage', () => {
  let dir = ''
  let folder = ''
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'dnd-img-')); folder = join(dir, 'map-images', 'main') })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))
  const files = () => { try { return readdirSync(folder) } catch { return [] } }

  it('importImage copies once under the hash name', async () => {
    writeFileSync(join(dir, 'cave.png'), png(1000, 600))
    writeFileSync(join(dir, 'same cave.PNG'), png(1000, 600))
    const a = await importImage(join(dir, 'cave.png'), folder)
    const b = await importImage(join(dir, 'same cave.PNG'), folder)
    expect(a).toEqual(b)
    expect(a).toMatchObject({ width: 1000, height: 600 })
    expect((a as { id: string }).id).toMatch(/^[0-9a-f]{64}\.png$/)
    expect(files()).toEqual([(a as { id: string }).id])
  })
  it('refuses a file that is not a picture', async () => {
    writeFileSync(join(dir, 'fake.png'), 'just some text')
    expect(await importImage(join(dir, 'fake.png'), folder)).toEqual({ error: 'Only PNG, JPEG and WebP pictures can be used.' })
    expect(files()).toEqual([])
  })
  it('importImage refuses a large file before reading it', async () => {
    const big = join(dir, 'big.png')
    const fd = openSync(big, 'w')
    ftruncateSync(fd, 41 * 1024 * 1024)
    closeSync(fd)
    expect(await importImage(big, folder)).toEqual({ error: 'The file is larger than 40 MB: make it smaller first.' })
    expect(files()).toEqual([])
  })
})

describe('serveMapImage', () => {
  let folder = ''
  beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'dnd-img-')) })
  afterEach(() => rmSync(folder, { recursive: true, force: true }))
  const hash = 'a'.repeat(64)
  it('serves hash names with their own type and no sniffing, and refuses the rest', async () => {
    writeFileSync(join(folder, `${hash}.webp`), 'w')
    writeFileSync(join(folder, `${hash}.jpg`), 'j')
    const ok = await serveMapImage(`map-image://img/${hash}.webp`, folder)
    expect(ok.status).toBe(200)
    expect(ok.headers.get('Content-Type')).toBe('image/webp')
    expect(ok.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect(await ok.text()).toBe('w')
    expect((await serveMapImage(`map-image://img/${hash}.jpg`, folder)).headers.get('Content-Type')).toBe('image/jpeg')
    for (const bad of [`map-image://other/${hash}.jpg`, 'map-image://img/..%2Fx.png', 'map-image://img/..%5Cx.png', 'map-image://img/C%3A%5Cx.png', `map-image://img/a%2F${hash}.jpg`, 'map-image://img/%E0%A4%A']) {
      expect((await serveMapImage(bad, folder)).status, bad).toBeGreaterThanOrEqual(403)
    }
    expect((await serveMapImage(`map-image://img/..%2F${hash}.jpg`, folder)).status).toBe(403)
    expect((await serveMapImage(`map-image://img/${'c'.repeat(64)}.png`, folder)).status).toBe(404)
  })
})

describe('mapImagePath', () => {
  const a = 'a'.repeat(64)
  it('accepts only hash names', () => {
    expect(mapImagePath('/data/img', `${a}.png`)).toBe(join('/data/img', `${a}.png`))
    for (const bad of [`../${a}.png`, `${'A'.repeat(64)}.png`, 'x.png', 'C:\\x.png', `${a}.gif`, `${a}.png/..`, `..\\${a}.png`, '']) {
      expect(mapImagePath('/data/img', bad)).toBeNull()
    }
  })
})
