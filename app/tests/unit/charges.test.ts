import { describe, expect, it } from 'vitest'
import { normalizeCharacter } from '../../src/shared/character'
import { canAttune, chargesInText, itemsToRecharge, regainCharges } from '../../src/shared/rules/charges'
import { longRest } from '../../src/shared/rules/rest'
import type { InventoryItem } from '../../src/shared/schema/character'
import { makeCharacter } from './helpers'

function item(id: string, extra: Partial<InventoryItem> = {}): InventoryItem {
  return { id, itemId: null, name: id, quantity: 1, weight: 0, equipped: false, attuned: false, notes: '', ...extra }
}

const wand = () => makeCharacter((c) => { c.inventory = [item('wand', { charges: { max: 7, used: 5, resetOn: 'long' } })] })

describe('chargesInText', () => {
  it('reads the printed number of charges', () => {
    expect(chargesInText('This wand has 7 charges.')).toBe(7)
    expect(chargesInText('You can expend 1 of its 10 charges.')).toBe(10)
    expect(chargesInText('The cube starts with 36 charges.')).toBe(36)
    expect(chargesInText('no uses')).toBeNull()
  })
  it('picks no number when the count is rolled or only regained', () => {
    expect(chargesInText('The sword has 1d8 + 1 charges.')).toBeNull()
    expect(chargesInText('It regains 3 expended charges daily at dawn.')).toBeNull()
  })
})

describe('regainCharges', () => {
  it('gives back the typed number, or all of them when blank', () => {
    const c = wand()
    const charges = c.inventory[0].charges!
    regainCharges(c, 'wand', 3)
    expect(charges.used).toBe(2)
    regainCharges(c, 'wand', -4)
    expect(charges.used).toBe(2)
    regainCharges(c, 'wand', null)
    expect(charges.used).toBe(0)
    regainCharges(c, 'wand', 3)
    expect(charges.used).toBe(0)
  })
  it('counts from the maximum when the maximum was lowered below used', () => {
    const c = wand()
    c.inventory[0].charges!.max = 3
    regainCharges(c, 'wand', 1)
    expect(c.inventory[0].charges!.used).toBe(2)
  })
})

describe('itemsToRecharge', () => {
  it('lists used items that return on this rest; a long rest includes short', () => {
    const c = makeCharacter((c) => {
      c.inventory = [
        item('long', { charges: { max: 7, used: 5, resetOn: 'long' } }),
        item('short', { charges: { max: 3, used: 1, resetOn: 'short' } }),
        item('hand', { charges: { max: 3, used: 1, resetOn: 'none' } }),
        item('full', { charges: { max: 3, used: 0, resetOn: 'short' } }),
        item('plain')
      ]
    })
    expect(itemsToRecharge(c, 'short').map((i) => i.id)).toEqual(['short'])
    expect(itemsToRecharge(c, 'long').map((i) => i.id)).toEqual(['long', 'short'])
  })
  it('resting alone changes no charges', () => {
    const c = wand()
    longRest(c, 10)
    expect(c.inventory[0].charges!.used).toBe(5)
  })
})

describe('canAttune', () => {
  const attuned = (n: number) => makeCharacter((c) => {
    c.inventory = [...Array.from({ length: n }, (_, i) => item(`a${i}`, { attuned: true })), item('next')]
  })
  it('blocks a fourth item but not one already attuned', () => {
    expect(canAttune(attuned(2), 'next')).toBe(true)
    expect(canAttune(attuned(3), 'next')).toBe(false)
    expect(canAttune(attuned(3), 'a0')).toBe(true)
  })
  it('keeps all four from a file that has four', () => {
    const c = normalizeCharacter(JSON.parse(JSON.stringify(attuned(4))))
    expect(c.inventory.filter((i) => i.attuned)).toHaveLength(4)
  })
})
