import { describe, expect, it } from 'vitest'
import type { DmPrep } from '../../src/shared/rules/dmPrep'
import { gridDims, isRevealed, newMap, setGrid, setRevealed, type GameMap, type Token } from '../../src/shared/rules/maps'
import {
  checkPlayerMove, fogRects, pictureKey, pictureSize, playerMap, setPlayersMove, shareMap, sharedMap, type BakedPicture,
} from '../../src/shared/rules/playerMap'

import { parseServerMessage } from '../../src/shared/live/protocol'
const img = { id: 'a'.repeat(64) + '.png', width: 100, height: 100 }
const prep = (): DmPrep => ({ encounters: [], tables: [], scenes: [], maps: [newMap('A', img, 'a'), newMap('B', img, 'b'), newMap('C', img, 'c')] })

describe('sharing a map with players', () => {
  it('shareMap shares one map at a time', () => {
    const p = shareMap(shareMap(prep(), 'a', true), 'b', true)
    expect(p.maps![0].players).toEqual({ shared: false, move: true })
    expect(p.maps![1].players).toEqual({ shared: true, move: true })
    expect(sharedMap(p)?.id).toBe('b')
  })

  it('sharing again keeps move off once the DM turned it off', () => {
    let p = setPlayersMove(shareMap(prep(), 'a', true), 'a', false)
    p = shareMap(shareMap(p, 'a', false), 'a', true)
    expect(p.maps![0].players).toEqual({ shared: true, move: false })
  })

  it('sharedMap is null when nothing is shared', () => {
    expect(sharedMap(prep())).toBeNull()
    expect(sharedMap(shareMap(shareMap(prep(), 'a', true), 'a', false))).toBeNull()
  })

  it('shareMap leaves untouched maps without a players key', () => {
    const p = shareMap(prep(), 'a', true)
    expect('players' in p.maps![1]).toBe(false)
    expect('players' in p.maps![2]).toBe(false)
    expect('players' in prep().maps![0]).toBe(false) // input not mutated
  })
})

const tok = (o: Partial<Token>): Token => ({ id: 't', label: 'T', color: '#112233', size: 1, col: 0, row: 0, hidden: false, owner: null, ...o })

function fogMap(cols: number, rows: number, off: number, reveal: (c: number, r: number) => boolean): GameMap {
  const base = newMap('M', { id: 'b'.repeat(64) + '.png', width: cols * 20 + off, height: rows * 20 + off }, 'm')
  let m = setGrid(base, { size: 20, offsetX: off, offsetY: off, show: true, feet: 5 })!
  for (let r = 0; r < gridDims(m).rows; r++)
    for (let c = 0; c < gridDims(m).cols; c++) if (reveal(c, r)) m = setRevealed(m, { col: c, row: r }, { col: c, row: r }, true)
  return m
}

describe('fogRects', () => {
  const cases: [number, number, number][] = [[10, 6, 0], [10, 6, 7], [7, 5, 3], [7, 5, 0]]
  it('covers every pixel touching fog and no pixel a pixel clear of it', () => {
    for (const [cols, rows, off] of cases) {
      const m = fogMap(cols, rows, off, (c, r) => (c * 3 + r * 5) % 4 !== 0 && c !== 2)
      const { cols: gc, rows: gr } = gridDims(m)
      const { width: W, height: H } = m.image
      for (const [ow, oh] of [[W, H], [Math.round(W / 2), Math.round(H / 2)]]) {
        const rects = fogRects(m, ow, oh)
        const inRect = (x: number, y: number) => rects.some((q) => x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h)
        const cellFogged = (c: number, r: number) => c < 0 || r < 0 || c >= gc || r >= gr || !isRevealed(m, c, r)
        const srcFogged = (sx: number, sy: number) => sx < off || sy < off || cellFogged(Math.floor((sx - off) / 20), Math.floor((sy - off) / 20))
        const kx = W / ow
        const ky = H / oh
        for (let y = 0; y < oh; y++)
          for (let x = 0; x < ow; x++) {
            // source rectangle of this output pixel, sampled on a fine lattice (edges inclusive of the open end)
            let touches = false
            for (let i = 0; i < 6 && !touches; i++)
              for (let j = 0; j < 6 && !touches; j++) touches = srcFogged((x + i / 6) * kx, (y + j / 6) * ky)
            if (touches) expect(inRect(x, y), `fogged pixel ${x},${y} (${cols}x${rows} off ${off} out ${ow})`).toBe(true)
            // wholly inside a revealed cell, one output pixel clear of its edges
            const x0 = (x - 1) * kx
            const x1 = (x + 2) * kx
            const y0 = (y - 1) * ky
            const y1 = (y + 2) * ky
            if (x0 >= off && y0 >= off && x1 < W && y1 < H) {
              const c = Math.floor((x0 - off) / 20)
              const r = Math.floor((y0 - off) / 20)
              if (Math.floor((x1 - off) / 20) === c && Math.floor((y1 - off) / 20) === r && !cellFogged(c, r))
                expect(inRect(x, y), `clear pixel ${x},${y}`).toBe(false)
            }
          }
      }
    }
  })

  it('is empty with fog off', () => {
    const m = fogMap(4, 4, 0, () => false)
    expect(fogRects({ ...m, fog: { ...m.fog, on: false } }, 80, 80)).toEqual([])
  })
})

describe('picture key and size', () => {
  it('pictureKey changes with fog and grid, not with tokens', () => {
    const m = fogMap(4, 4, 0, (c) => c === 0)
    const k = pictureKey(m)
    expect(pictureKey({ ...m, tokens: [tok({ col: 2 })] })).toBe(k)
    expect(pictureKey(setRevealed(m, { col: 1, row: 1 }, { col: 1, row: 1 }, true))).not.toBe(k)
    expect(pictureKey({ ...m, fog: { ...m.fog, on: false } })).not.toBe(k)
    expect(pictureKey({ ...m, grid: { ...m.grid, size: 10 } })).not.toBe(k)
    expect(pictureKey({ ...m, grid: { ...m.grid, offsetX: 5 } })).not.toBe(k)
  })

  it('pictureSize caps the longer side at 3072', () => {
    const at = (width: number, height: number) => pictureSize({ image: { id: 'x', width, height } } as GameMap)
    expect(at(9000, 5000)).toEqual({ width: 3072, height: 1707 })
    expect(at(800, 600)).toEqual({ width: 800, height: 600 })
  })
})

describe('playerMap', () => {
  const ME = 'pc-me'
  function shared(): { prep: DmPrep; map: GameMap } {
    let m = fogMap(6, 4, 0, (c) => c < 3)
    m = {
      ...m,
      id: 'SECRET-1', name: 'SECRET-2',
      image: { ...m.image, id: 'c'.repeat(64) + '.png' },
      tokens: [
        tok({ id: 'mine', label: 'Mine', owner: ME }),
        tok({ id: 'other', label: 'Other', owner: 'SECRET-3', col: 1 }),
        tok({ id: 'hid', label: 'SECRET-4', hidden: true, col: 1, row: 1 }),
        tok({ id: 'fog', label: 'SECRET-5', col: 4, row: 3 }),
      ],
      pins: [
        { id: 'p1', x: 0.1, y: 0.1, label: 'Open pin', page: { area: 'notes', path: 'SECRET-6' }, revealed: true },
        { id: 'p2', x: 0.9, y: 0.9, label: 'SECRET-7', page: null, revealed: true },
        { id: 'p3', x: 0.1, y: 0.2, label: 'SECRET-8', page: null, revealed: false },
      ],
      templates: [
        { id: 'SECRET-9', shape: 'sphere', feet: 10, x: 1, y: 1, angle: 0, color: '#ff0000', shown: false },
        { id: 'tpl', shape: 'cone', feet: 15, x: 1, y: 1, angle: 0, color: 'red; background:url(x)', shown: true },
      ],
      players: { shared: true, move: true },
    }
    return { prep: { encounters: [], tables: [], scenes: [], maps: [m] }, map: m }
  }
  const baked = (key: string): BakedPicture => ({ key, id: 'd'.repeat(64) + '.jpg', width: 10, height: 10, data: 'AAAA' })

  it('sends no secret and marks only the player\'s own token', () => {
    const { prep, map } = shared()
    const r = playerMap(prep, [baked(pictureKey(map))], ME)
    expect(r.kind).toBe('ready')
    if (r.kind !== 'ready') return
    const json = JSON.stringify(r.map)
    for (let n = 1; n <= 9; n++) expect(json).not.toContain(`SECRET-${n}`)
    expect(json).not.toContain('c'.repeat(64))
    expect(r.map.tokens.map((t) => [t.id, t.mine])).toEqual([['mine', true], ['other', false]])
    expect(r.map.picture).toEqual({ id: 'd'.repeat(64) + '.jpg', width: map.image.width, height: map.image.height })
    expect(r.map.canMove).toBe(true)
    expect(r.map.templates[0].color).toBe('#8a8a8a')
  })

  it('cuts oversized lists so the message still parses', () => {
    const { prep, map } = shared()
    const many = { ...map, tokens: Array.from({ length: 300 }, (_, i) => tok({ id: `t${i}`, label: 'x'.repeat(40) })), pins: Array.from({ length: 300 }, (_, i) => ({ id: `p${i}`, x: 0.1, y: 0.1, label: 'y'.repeat(60), page: null, revealed: true })) }
    const r = playerMap({ ...prep, maps: [many] }, [baked(pictureKey(many))], ME)
    if (r.kind !== 'ready') throw new Error('not ready')
    expect(r.map.tokens).toHaveLength(200)
    expect(r.map.pins).toHaveLength(200)
    expect(parseServerMessage({ type: 'map', map: r.map })).not.toBeNull()
  })

  it('waits for the picture of the current fog', () => {
    const { prep, map } = shared()
    expect(playerMap(prep, [baked('old')], ME).kind).toBe('wait')
    expect(playerMap(prep, [baked('old'), baked(pictureKey(map))], ME).kind).toBe('ready')
    expect(playerMap(shareMap(prep, 'SECRET-1', false), [baked(pictureKey(map))], ME).kind).toBe('none')
  })
})

describe('checkPlayerMove', () => {
  const ME = 'pc-me'
  const prepWith = (tokens: Token[], fogOn = true, move = true, revealCols = 4): DmPrep => {
    let m = fogMap(6, 4, 0, (c) => c < revealCols)
    m = { ...m, tokens, fog: { ...m.fog, on: fogOn }, players: { shared: true, move } }
    return { encounters: [], tables: [], scenes: [], maps: [m] }
  }
  const mine = tok({ id: 'a', owner: ME })
  const err = (p: DmPrep, t: string, c: number, r: number) => {
    const x = checkPlayerMove(p, ME, t, c, r)
    return x.ok ? 'ok' : x.error
  }

  it('moves only the own token onto revealed cells', () => {
    const other = tok({ id: 'b', owner: 'x', col: 3 })
    const x = checkPlayerMove(prepWith([mine, other]), ME, 'a', 2, 2)
    expect(x.ok).toBe(true)
    if (!x.ok) return
    expect(x.prep.maps![0].tokens.map((t) => [t.col, t.row])).toEqual([[2, 2], [3, 0]])
  })

  it('refuses tokens that are not the player\'s own', () => {
    for (const t of [tok({ id: 'a', owner: 'x' }), tok({ id: 'a', owner: null }), tok({ id: 'a', owner: ME, hidden: true }), tok({ id: 'a', owner: ME, col: 5 })])
      expect(err(prepWith([t]), 'a', 1, 1)).toBe('That is not your token')
    expect(err(prepWith([mine]), 'zzz', 1, 1)).toBe('That is not your token')
  })

  it('refuses when movement is locked or nothing is shared', () => {
    expect(err(prepWith([mine], true, false), 'a', 1, 1)).toBe('The DM has locked movement')
    const p = prepWith([mine])
    expect(err(shareMap(p, 'm', false), 'a', 1, 1)).not.toBe('ok')
  })

  it('refuses off the map and into the fog', () => {
    const big = tok({ id: 'a', owner: ME, size: 2 })
    expect(err(prepWith([big], false), 'a', 5, 0)).toBe('That is off the map')
    expect(err(prepWith([mine]), 'a', 1.5, 0)).toBe('That is off the map')
    expect(err(prepWith([mine]), 'a', -1, 0)).toBe('That is off the map')
    expect(err(prepWith([big]), 'a', 3, 0)).toBe('You cannot move into the fog')
    expect(err(prepWith([mine]), 'a', 4, 0)).toBe('You cannot move into the fog')
    expect(err(prepWith([mine], false, true, 0), 'a', 5, 3)).toBe('ok')
  })
})
