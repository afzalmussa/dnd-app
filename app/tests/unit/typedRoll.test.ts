import { describe, expect, it } from 'vitest'
import { typedRoll } from '../../src/shared/rules/typedRoll'

describe('typedRoll', () => {
  it('accepts whole numbers from 1 to the die size', () => {
    expect(typedRoll(1, 12)).toBe(1)
    expect(typedRoll(7, 12)).toBe(7)
    expect(typedRoll(12, 12)).toBe(12)
  })

  it('refuses anything else', () => {
    for (const bad of [null, 0, -1, 13, 2.5]) expect(typedRoll(bad, 12)).toBeNull()
  })
})
