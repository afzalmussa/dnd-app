import { describe, expect, it } from 'vitest'
import {
  addMonsters, addPlayer, changeHp, emptyEncounter, loadFight, nextTurn, removeCombatant, saveFight, totalXp, turnOrder,
  type MonsterStats
} from '../../src/shared/rules/encounter'

const goblin: MonsterStats = {
  id: 'monster.goblin.mm', name: 'Goblin', size: 'Small', creatureType: 'Fey', alignment: 'Chaotic Neutral', ac: 15, acNote: null,
  initiative: { bonus: 2, score: 12 }, hp: { average: 10, dice: '3d6' }, speed: '30 ft.', abilities: {}, skills: null, resistances: null,
  vulnerabilities: null, immunities: null, senses: null, languages: null, cr: '1/4', xp: 50, pb: 2, sections: {}, source: { page: 1, flags: [] }
}

describe('encounter tracker', () => {
  it('numbers several of the same monster and sums XP', () => {
    let s = addMonsters(emptyEncounter(), goblin, 3)
    expect(s.combatants.map((c) => c.name)).toEqual(['Goblin 1', 'Goblin 2', 'Goblin 3'])
    expect(totalXp(s)).toBe(150)
    s = addMonsters(addMonsters(emptyEncounter(), goblin, 1), goblin, 1)
    expect(s.combatants.map((c) => c.name)).toEqual(['Goblin 1', 'Goblin 2'])
    expect(addMonsters(emptyEncounter(), goblin, 1).combatants[0].name).toBe('Goblin')
  })

  it('moves through turns and starts a new round after the last', () => {
    let s = addPlayer(addPlayer(emptyEncounter(), 'A', 10, 5, 10), 'B', 5, 5, 10)
    s = nextTurn(s)
    expect(s).toMatchObject({ turn: 1, round: 1 })
    s = nextTurn(s)
    expect(s).toMatchObject({ turn: 0, round: 2 })
  })

  it('keeps hit points between 0 and the maximum', () => {
    let s = addMonsters(emptyEncounter(), goblin, 1)
    const id = s.combatants[0].id
    s = changeHp(s, id, -4)
    expect(s.combatants[0].hp).toBe(6)
    expect(changeHp(s, id, -99).combatants[0].hp).toBe(0)
    expect(changeHp(s, id, 99).combatants[0].hp).toBe(10)
  })

  it('keeps the current turn on the same creature when another is removed', () => {
    let s = addPlayer(addPlayer(addPlayer(emptyEncounter(), 'A', 20, 5, 10), 'B', 10, 5, 10), 'C', 5, 5, 10)
    s = nextTurn(s) // B's turn
    const a = s.combatants[0].id
    s = removeCombatant(s, a)
    expect(turnOrder(s)[s.turn].name).toBe('B')
  })
})

describe('saved fights', () => {
  const battle = () => {
    let s = addPlayer(addPlayer(emptyEncounter(), 'A', 18, 12, 14), 'B', 7, 9, 11)
    s = addMonsters(s, goblin, 2)
    s = { ...s, round: 4, turn: 2, combatants: s.combatants.map((c) => (c.player ? c : { ...c, hp: 3, initiative: 15, conditions: ['Prone'], note: 'n' })) }
    return s
  }

  it('keeps the enemies only, at full hit points with no initiative', () => {
    const saved = saveFight(battle(), 'Bridge')
    expect(saved.name).toBe('Bridge')
    expect(saved.enemies).toHaveLength(2)
    for (const e of saved.enemies) expect(e).toMatchObject({ player: false, hp: 10, initiative: null, conditions: ['Prone'], note: 'n' })
    expect(saveFight(battle(), 'Bridge', 'kept').id).toBe('kept')
  })

  it('rests limited uses but remembers the lair', () => {
    const now = battle()
    const used = { ...now, combatants: now.combatants.map((c) => (c.player ? c : { ...c, inLair: true, used: { legendary: 2 }, spent: ['Zap (Recharge 6)'] })) }
    for (const e of saveFight(used, 'Bridge').enemies) {
      expect(e.inLair).toBe(true)
      expect(e).not.toHaveProperty('used')
      expect(e).not.toHaveProperty('spent')
    }
  })

  it('loads over the enemies, keeping the party, with new ids from round 1', () => {
    const saved = saveFight(battle(), 'Bridge')
    const now = battle()
    const s = loadFight(now, saved)
    expect(s).toMatchObject({ round: 1, turn: 0 })
    expect(s.combatants.filter((c) => c.player).map((c) => [c.name, c.initiative])).toEqual([['A', null], ['B', null]])
    const enemies = s.combatants.filter((c) => !c.player)
    expect(enemies.map((c) => c.name)).toEqual(['Goblin 1', 'Goblin 2'])
    const used = [...saved.enemies, ...now.combatants].map((c) => c.id)
    for (const e of enemies) expect(used).not.toContain(e.id)
    expect(new Set(enemies.map((c) => c.id)).size).toBe(2)
  })
})

describe('removing the creature whose turn it is', () => {
  const spent = () => {
    const s = addPlayer(addPlayer(addPlayer(emptyEncounter(), 'A', 20, 5, 10), 'B', 10, 5, 10), 'C', 5, 5, 10)
    return { ...s, combatants: s.combatants.map((c) => ({ ...c, used: { legendary: 2, ward: 1 } })) }
  }
  it('refills the legendary uses of the creature that becomes current, and no others', () => {
    const s = spent()
    const next = removeCombatant(s, s.combatants[0].id)
    expect(next.combatants.map((c) => c.used)).toEqual([{ legendary: 0, ward: 1 }, { legendary: 2, ward: 1 }])
  })
  it('refills nothing when another creature is removed', () => {
    const s = spent()
    expect(removeCombatant(s, s.combatants[2].id).combatants.map((c) => c.used?.legendary)).toEqual([2, 2])
  })
})
