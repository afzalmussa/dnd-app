// A random table typed or pasted as text, one row per line. The DM rolls; this only reads the rows.

export interface TableRow { from: number; to: number; text: string }

// "4 text", "1-3: text", "01–05) text". The number must end there, so "2d6 wolves" and "1.5 miles" are plain lines.
const NUMBERED = /^(\d+)(?:\s*[-–—]\s*(\d+))?(?:[:.)](?!\d)\s*|\s+|$)(.*)$/
const value = (digits: string) => (digits === '00' ? 100 : Number(digits))
const span = (from: number, to: number) => (from === to ? `${from}` : `${from}–${to}`)
const DICE = [4, 6, 8, 10, 12, 20, 100]

export function parseTable(text: string): { rows: TableRow[]; die: string; problems: string[] } {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const found = lines.map((line) => ({ line, m: line.match(NUMBERED) }))
  const numbered = found.some((f) => f.m)
  const rows: TableRow[] = numbered
    ? found.flatMap(({ m }) => (m ? [{ from: value(m[1]), to: value(m[2] ?? m[1]), text: m[3].trim() }] : []))
    : lines.map((line, i) => ({ from: i + 1, to: i + 1, text: line }))
  if (rows.length === 0) return { rows, die: '', problems: [] }

  const problems = numbered ? found.filter((f) => !f.m).map((f) => `No number on: ${f.line}`) : []
  problems.push(...rows.filter((r) => r.from > r.to).map((r) => `Backwards range: ${span(r.from, r.to)}`))
  const sorted = rows.filter((r) => r.from <= r.to).sort((a, b) => a.from - b.from)
  let end = (sorted[0]?.from ?? 0) - 1
  for (const r of sorted) {
    if (r.from > end + 1) problems.push(`No row for ${span(end + 1, r.from - 1)}`)
    if (r.from <= end) problems.push(`More than one row for ${span(r.from, Math.min(r.to, end))}`)
    end = Math.max(end, r.to)
  }

  const low = Math.min(...rows.map((r) => r.from))
  const high = Math.max(...rows.map((r) => r.to))
  return { rows, die: low === 1 && DICE.includes(high) ? `d${high}` : `${low}–${high}`, problems }
}

export const rowFor = (rows: TableRow[], n: number): TableRow | null => rows.find((r) => n >= r.from && n <= r.to) ?? null
