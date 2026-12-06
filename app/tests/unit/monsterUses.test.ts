import { describe, expect, it } from 'vitest'
import { addMonsters, addPlayer, emptyEncounter, nextTurn, type EncounterState, type MonsterStats } from '../../src/shared/rules/encounter'
import { hasLair, markSpent, monsterUses, recharge, returnUse, setInLair, spendUse } from '../../src/shared/rules/monsterUses'

const monster = (sections: MonsterStats['sections']) => ({ id: 'monster.mire.user', name: 'Mire Tyrant', hp: { average: 40, dice: '9d8' }, sections }) as MonsterStats
const entry = (name: string, text = 'Made up.') => ({ name, text })

const tyrant = monster({
  traits: [entry('Ward (2/Day, or 3/Day in Lair)'), entry('Song (1/Day)'), entry('Slither')],
  actions: [entry('Bite (Recharge 5–6)'), entry('Claw (Recharge 5-6)'), entry('Zap (Recharge 6)'), entry('Molt (Recharge after a Short or Long Rest)')],
  legendaryActions: [entry('', 'Legendary Action Uses: 3 (4 in Lair). Immediately after another creature’s turn, it acts.'), entry('Lunge')]
})

describe('reading limited uses from a stat block', () => {
  it('finds legendary, per-day and recharge abilities', () => {
    expect(monsterUses(tyrant, false)).toEqual([
      { key: 'legendary', label: 'Legendary', kind: 'legendary', max: 3, recharge: null },
      { key: 'Ward (2/Day, or 3/Day in Lair)', label: 'Ward', kind: 'perDay', max: 2, recharge: null },
      { key: 'Song (1/Day)', label: 'Song', kind: 'perDay', max: 1, recharge: null },
      { key: 'Bite (Recharge 5–6)', label: 'Bite', kind: 'recharge', max: 1, recharge: '5–6' },
      { key: 'Claw (Recharge 5-6)', label: 'Claw', kind: 'recharge', max: 1, recharge: '5–6' },
      { key: 'Zap (Recharge 6)', label: 'Zap', kind: 'recharge', max: 1, recharge: '6' },
      { key: 'Molt (Recharge after a Short or Long Rest)', label: 'Molt', kind: 'recharge', max: 1, recharge: 'after a Short or Long Rest' }
    ])
  })

  it('uses the lair numbers in the lair', () => {
    expect(monsterUses(tyrant, true).slice(0, 3).map((u) => u.max)).toEqual([4, 3, 1])
  })

  it('gives nothing for a monster without limited uses, even with an incomplete block', () => {
    expect(monsterUses(monster({ actions: [entry('Slap'), entry('Recharge after a Short or Long Rest', 'A rules note, not an ability.')] }), false)).toEqual([])
    expect(monsterUses({} as MonsterStats, false)).toEqual([])
  })

  it('knows a lair monster only when "in Lair" appears', () => {
    expect(hasLair(tyrant)).toBe(true)
    expect(hasLair(monster({ traits: [entry('Den', 'It sleeps in its lair.')] }))).toBe(false)
    expect(hasLair({} as MonsterStats)).toBe(false)
  })
})

describe('tracking uses in a fight', () => {
  // As a fight stored before this feature: no used, spent or inLair.
  const fight = () => {
    const s = addPlayer(addMonsters(emptyEncounter(), tyrant, 1), 'A', 10, 5, 10)
    return { ...s, combatants: s.combatants.map((c) => (c.player ? c : { ...c, initiative: 20 })) }
  }
  const beast = (s: EncounterState) => s.combatants[0]

  it('spends no more than the maximum and returns no lower than none', () => {
    let s: EncounterState = fight()
    const id = beast(s).id
    expect(beast(returnUse(s, id, 'legendary')).used?.legendary).toBe(0)
    for (let i = 0; i < 5; i++) s = spendUse(s, id, 'legendary', 3)
    expect(beast(s).used?.legendary).toBe(3)
    expect(beast(returnUse(s, id, 'legendary')).used?.legendary).toBe(2)
    expect(s.combatants[1].used).toBeUndefined()
  })

  it('returns a use at once after the maximum has dropped', () => {
    let s: EncounterState = fight()
    const id = beast(s).id
    for (let i = 0; i < 4; i++) s = spendUse(s, id, 'legendary', 4)
    expect(beast(returnUse(s, id, 'legendary', 3)).used?.legendary).toBe(2)
  })

  it('refills legendary uses only when that creature starts its turn', () => {
    let s: EncounterState = fight()
    const id = beast(s).id
    s = spendUse(spendUse(s, id, 'legendary', 3), id, 'Song (1/Day)', 1)
    s = nextTurn(s) // the player
    expect(beast(s).used).toEqual({ legendary: 1, 'Song (1/Day)': 1 })
    s = nextTurn(s) // the monster again
    expect(beast(s).used).toEqual({ legendary: 0, 'Song (1/Day)': 1 })
    expect(s.combatants[1].used).toBeUndefined()
  })

  it('marks an ability spent once and recharges it', () => {
    let s: EncounterState = fight()
    const id = beast(s).id
    expect(beast(recharge(s, id, 'Zap (Recharge 6)')).spent).toEqual([])
    s = markSpent(markSpent(s, id, 'Zap (Recharge 6)'), id, 'Zap (Recharge 6)')
    expect(beast(s).spent).toEqual(['Zap (Recharge 6)'])
    expect(beast(recharge(s, id, 'Zap (Recharge 6)')).spent).toEqual([])
  })

  it('notes that a creature is in its lair', () => {
    const s = fight()
    expect(beast(setInLair(s, beast(s).id, true)).inLair).toBe(true)
    expect(nextTurn(s).turn).toBe(1)
  })
})

describe('a recharge range typed with an em dash', () => {
  it('is read like the others', () => {
    expect(monsterUses(monster({ actions: [entry('Bite (Recharge 5—6)')] }), false)[0].recharge).toBe('5–6')
  })
})
