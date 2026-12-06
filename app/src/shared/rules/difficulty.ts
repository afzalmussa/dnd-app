// Encounter difficulty. Every number comes from the imported data pack (data-pack/dmg/encounter-xp.json);
// a table that is incomplete or doubtful is refused, so a wrong band is never shown.

export interface EncounterXpTable {
  ruleset: string
  bands: string[]
  levels: number[][] // [level - 1][band]: one character's XP threshold
  multipliers: { minMonsters: number; x: number }[] | null
  partyEdges: { below: number; above: number } | null // multipliers beyond each end, for small and large parties
}

export interface Rating {
  band: string | null // null: below the first band
  total: number
  adjusted: number
  multiplier: number
  thresholds: { band: string; xp: number }[]
}

const isNumber = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)
// A hand-edited sheet can give a level that is no number: that character is not counted.
export const countsLevel = isNumber

const rises = (list: number[]) => list.every((n, i) => i === 0 || n > list[i - 1])

export function readEncounterXp(raw: unknown): EncounterXpTable | null {
  const t = raw as (Partial<EncounterXpTable> & { source?: { flags?: unknown } }) | null
  if (!t || typeof t.ruleset !== 'string') return null
  // The importer writes the file even when it found problems, and lists them here.
  const flags = t.source?.flags
  if (flags !== undefined && !(Array.isArray(flags) && flags.length === 0)) return null
  const { ruleset, bands, levels, multipliers, partyEdges } = t
  if (!Array.isArray(bands) || bands.length === 0 || !bands.every((b) => typeof b === 'string')) return null
  if (!Array.isArray(levels) || levels.length !== 20) return null
  if (!levels.every((row) => Array.isArray(row) && row.length === bands.length && row.every(isNumber) && rises(row))) return null
  if (multipliers === null) return { ruleset, bands, levels, multipliers: null, partyEdges: null }
  if (!Array.isArray(multipliers) || multipliers.length !== 6) return null
  if (!multipliers.every((m) => m && isNumber(m.minMonsters) && isNumber(m.x) && m.x > 0)) return null
  if (multipliers[0].minMonsters !== 1 || !rises(multipliers.map((m) => m.minMonsters)) || !rises(multipliers.map((m) => m.x))) return null
  if (!partyEdges || !isNumber(partyEdges.below) || !isNumber(partyEdges.above)) return null
  if (!(partyEdges.below > 0 && rises([partyEdges.below, multipliers[0].x]) && rises([multipliers[5].x, partyEdges.above]))) return null
  return { ruleset, bands, levels, multipliers, partyEdges }
}

export function rateEncounter(table: EncounterXpTable, partyLevels: number[], enemyXp: number[]): Rating | null {
  const party = partyLevels.filter(countsLevel).map((level) => Math.max(1, Math.min(20, Math.round(level))))
  if (party.length === 0) return null
  const thresholds = table.bands.map((band, b) => ({
    band, xp: party.reduce((sum, level) => sum + table.levels[level - 1][b], 0)
  }))
  const monsters = enemyXp.filter((xp) => xp > 0)
  const total = monsters.reduce((sum, xp) => sum + xp, 0)
  let multiplier = 1
  if (table.multipliers && table.partyEdges && monsters.length > 0) {
    const ladder = [table.partyEdges.below, ...table.multipliers.map((m) => m.x), table.partyEdges.above]
    const row = table.multipliers.filter((m) => m.minMonsters <= monsters.length).length // 1-based, so it indexes the ladder
    multiplier = ladder[row + (party.length < 3 ? 1 : party.length >= 6 ? -1 : 0)]
  }
  const adjusted = total * multiplier
  const band = thresholds.filter((t) => t.xp <= adjusted).pop()?.band ?? null
  return { band, total, adjusted, multiplier, thresholds }
}
