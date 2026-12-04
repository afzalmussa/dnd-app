import { describe, expect, it } from 'vitest'
import { castSpell, concentrationDC, endConcentration, slotOptions } from '../../src/shared/rules/casting'
import { applyDamage } from '../../src/shared/rules/hitPoints'
import { longRest } from '../../src/shared/rules/rest'
import type { SpellDetails, SpellEntry } from '../../src/shared/schema/character'
import { makeCharacter } from './helpers'

function spell(name: string, level: number, extra: Partial<SpellDetails> = {}): SpellEntry {
  const details: SpellDetails = { school: '', castingTime: '', range: '', components: '', duration: '', concentration: false, ritual: false, description: '', higherLevels: null, classes: [], source: '', ...extra }
  return { id: name, spellId: null, name, level, prepared: true, notes: '', details }
}

function caster() {
  return makeCharacter((c) => {
    c.spellcasting.slotsMax = [2, 1, 0, 0, 0, 0, 0, 0, 0]
    c.state.spellSlotsUsed = [2, 0, 0, 0, 0, 0, 0, 0, 0]
    c.state.hpCurrent = 20
    c.spells = [spell('Bless', 1, { concentration: true }), spell('Alarm', 1, { ritual: true }), spell('Light', 0), spell('Web', 2, { concentration: true })]
  })
}

describe('concentrationDC', () => {
  it('is 10 or half the damage, at most 30', () => {
    expect(concentrationDC(7)).toBe(10)
    expect(concentrationDC(31)).toBe(15)
    expect(concentrationDC(90)).toBe(30)
  })
})

describe('casting', () => {
  it('offers only unused slots of the spell level or higher', () => {
    expect(slotOptions(caster(), 1)).toEqual([2])
    expect(slotOptions(caster(), 3)).toEqual([])
  })

  it('spends the chosen slot and starts concentrating; a used-up slot changes nothing', () => {
    const c = caster()
    expect(castSpell(c, 'Bless', 2).ok).toBe(true)
    expect(c.state.spellSlotsUsed[1]).toBe(1)
    expect(c.state.concentration).toEqual({ spellEntryId: 'Bless', name: 'Bless' })
    const before = structuredClone(c)
    expect(castSpell(c, 'Bless', 2).ok).toBe(false)
    expect(c).toEqual(before)
  })

  it('uses no slot for rituals and cantrips, and keeps concentration for other spells', () => {
    const c = caster()
    c.state.concentration = { spellEntryId: 'Bless', name: 'Bless' }
    const used = [...c.state.spellSlotsUsed]
    expect(castSpell(c, 'Alarm', 'ritual').ok).toBe(true)
    expect(castSpell(c, 'Light', 'cantrip').ok).toBe(true)
    expect(c.state.spellSlotsUsed).toEqual(used)
    expect(c.state.concentration?.name).toBe('Bless')
  })

  it('refuses a slot below the spell level, a ritual cast of a non-ritual, and a free cast of a levelled spell', () => {
    const c = caster()
    c.state.spellSlotsUsed = [0, 0, 0, 0, 0, 0, 0, 0, 0]
    const before = structuredClone(c)
    expect(castSpell(c, 'Web', 1).ok).toBe(false)
    expect(castSpell(c, 'Bless', 'ritual').ok).toBe(false)
    expect(castSpell(c, 'Bless', 'cantrip').ok).toBe(false)
    expect(castSpell(c, 'nothing', 1).ok).toBe(false)
    expect(c).toEqual(before)
  })

  it('replaces an earlier concentration', () => {
    const c = caster()
    c.state.concentration = { spellEntryId: 'Bless', name: 'Bless' }
    expect(castSpell(c, 'Web', 2)).toMatchObject({ ok: true, message: expect.stringContaining('Bless') })
    expect(c.state.concentration?.name).toBe('Web')
    endConcentration(c)
    expect(c.state.concentration).toBeNull()
  })

  it('ends at 0 HP and on a long rest, not on lesser damage', () => {
    const c = caster()
    c.state.concentration = { spellEntryId: 'Bless', name: 'Bless' }
    applyDamage(c, 5)
    expect(c.state.concentration?.name).toBe('Bless')
    applyDamage(c, 50)
    expect(c.state.concentration).toBeNull()
    c.state.concentration = { spellEntryId: 'Bless', name: 'Bless' }
    longRest(c, 20)
    expect(c.state.concentration).toBeNull()
  })

  it('a character without the concentration key takes damage and rests', () => {
    const c = makeCharacter((c) => { c.state.hpCurrent = 3 })
    expect('concentration' in c.state).toBe(false)
    applyDamage(c, 9)
    longRest(c, 10)
    expect(c.state.hpCurrent).toBe(10)
  })
})
