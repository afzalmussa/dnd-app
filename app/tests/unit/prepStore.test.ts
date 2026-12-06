import { describe, expect, it, vi } from 'vitest'
import { emptyPrep, type DmPrep } from '../../src/shared/rules/dmPrep'

// The hook is only a window onto the store: run it outside React to reach `change`.
vi.mock('react', () => ({ useSyncExternalStore: (_s: unknown, get: () => unknown) => get(), useEffect: () => {} }))

const tick = () => new Promise((r) => setTimeout(r, 0))

describe('prep store saving', () => {
  it('savePrepNow waits for the save in flight; two quick changes save in order, the second holding both', async () => {
    const releases: (() => void)[] = []
    const saved: DmPrep[] = []
    const saveDmPrep = vi.fn((p: DmPrep) => { saved.push(p); return new Promise<void>((res) => { releases.push(res) }) })
    ;(globalThis as unknown as { window: unknown }).window = { api: { getDmPrep: async () => emptyPrep(), saveDmPrep } }
    const { savePrepNow, useDmPrep } = await import('../../src/renderer/src/dm/prepStore')
    const { change } = useDmPrep()
    const a = change((p) => ({ ...p, tables: [{ id: 'a', name: 'A', text: '' }] }))
    const b = change((p) => ({ ...p, tables: [...p.tables, { id: 'b', name: 'B', text: '' }] }))
    let done = false
    const now = savePrepNow().then(() => { done = true })
    await tick()
    expect(saved).toHaveLength(1)
    expect(done).toBe(false)
    releases[0]()
    await tick()
    expect(saved).toHaveLength(2)
    expect(done).toBe(false)
    releases[1]()
    await Promise.all([a, b, now])
    expect(done).toBe(true)
    expect(saved[0].tables.map((t) => t.id)).toEqual(['a'])
    expect(saved[1].tables.map((t) => t.id)).toEqual(['a', 'b'])
  })

  it('a move applied through change keeps a DM edit made at the same time', async () => {
    vi.resetModules()
    const { newMap, addToken } = await import('../../src/shared/rules/maps')
    const { checkPlayerMove } = await import('../../src/shared/rules/playerMap')
    let m = newMap('A', { id: 'a'.repeat(64) + '.png', width: 100, height: 100 }, 'm1')
    m = { ...addToken(m, { id: 't1', label: 'T', color: '#8a8a8a', size: 1, col: 0, row: 0, hidden: false, owner: 'pc' }), fog: { on: false, cells: '' }, players: { shared: true, move: true } }
    const start = { ...emptyPrep(), maps: [m] }
    const releases: (() => void)[] = []
    const saved: DmPrep[] = []
    const saveDmPrep = vi.fn((p: DmPrep) => { saved.push(p); return new Promise<void>((res) => { releases.push(res) }) })
    ;(globalThis as unknown as { window: unknown }).window = { api: { getDmPrep: async () => start, saveDmPrep } }
    const { useDmPrep } = await import('../../src/renderer/src/dm/prepStore')
    const { change } = useDmPrep()
    const a = change((p) => ({ ...p, maps: p.maps!.map((x) => ({ ...x, name: 'Renamed' })) }))
    const b = change((p) => { const r = checkPlayerMove(p, 'pc', 't1', 2, 3); return r.ok ? r.prep : p })
    await tick()
    releases[0]()
    await tick()
    releases[1]()
    await Promise.all([a, b])
    const last = saved[saved.length - 1].maps![0]
    expect(last.name).toBe('Renamed')
    expect([last.tokens[0].col, last.tokens[0].row]).toEqual([2, 3])
  })
})
