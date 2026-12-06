// Which display the player screen opens on.
import { describe, expect, it, vi } from 'vitest'
import { pickDisplay } from '../../src/main/playerScreen'

vi.mock('electron', () => ({ app: { isPackaged: false, getPath: () => '' }, BrowserWindow: class {}, screen: {} }))

const display = (id: number, x: number) => ({ id, bounds: { x, y: 0, width: 1920, height: 1080 } })

describe('pickDisplay', () => {
  it('gives null with one display', () => {
    expect(pickDisplay([display(1, 0)], 1)).toBeNull()
  })
  it('gives the display that is not the primary', () => {
    expect(pickDisplay([display(2, 1920), display(1, 0)], 1)).toEqual(display(2, 1920).bounds)
  })
  it('gives the first one that is not the primary', () => {
    expect(pickDisplay([display(1, 0), display(2, 1920), display(3, 3840)], 1)).toEqual(display(2, 1920).bounds)
  })
})
