// The campaign's own calendar and weather: optional fields of campaign.json.

import type { Campaign } from '../api'
import { formatGameTime } from './effects'

// month counts from 0 and day from 1: together with year they are the date of Day 1.
export interface Calendar {
  months: { name: string; days: number }[]
  year: number
  month: number
  day: number
}

const MAX_MONTHS = 100
const MAX_NAME = 40
const MAX_DAYS = 1000
export const MAX_WEATHER = 200

const whole = (n: unknown, min: number, max: number): n is number => Number.isInteger(n) && (n as number) >= min && (n as number) <= max

function readMonth(raw: any): Calendar['months'][number] | null {
  const name = typeof raw?.name === 'string' ? raw.name.trim() : ''
  return name && name.length <= MAX_NAME && whole(raw.days, 1, MAX_DAYS) ? { name, days: raw.days } : null
}

export function readCalendar(raw: unknown): Calendar | null {
  const c = raw as any
  if (!Array.isArray(c?.months) || !whole(c.months.length, 1, MAX_MONTHS)) return null
  const months: (Calendar['months'][number] | null)[] = c.months.map(readMonth)
  if (months.includes(null) || !Number.isSafeInteger(c.year) || !whole(c.month, 0, months.length - 1)) return null
  if (!whole(c.day, 1, months[c.month]!.days)) return null
  return { months: months as Calendar['months'], year: c.year, month: c.month, day: c.day }
}

// One month per line: "Hammer 30" or "Hammer, 30".
export function parseMonths(text: string): { months: Calendar['months']; problems: string[] } {
  const months: Calendar['months'] = []
  const problems: string[] = []
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return
    const found = /^(.*?)[\s,]+(\d+)$/.exec(line.trim())
    const month = found && readMonth({ name: found[1], days: Number(found[2]) })
    if (month) months.push(month)
    else problems.push(`Line ${i + 1}: "${line.trim()}" needs a name (up to ${MAX_NAME} characters) and then 1 to ${MAX_DAYS} days.`)
  })
  if (months.length > MAX_MONTHS) problems.push(`A calendar has at most ${MAX_MONTHS} months.`)
  if (months.length === 0 && problems.length === 0) problems.push('Type at least one month.')
  return { months, problems }
}

// "3 Mirtul 1492, 09:30 (Day 12)", or "Day 12, 09:30" without a calendar.
export function campaignDate(c: Campaign | null, minutes: number): string {
  const plain = formatGameTime(minutes)
  const calendar = c?.calendar
  if (!calendar) return plain
  const { months } = calendar
  const yearLength = months.reduce((sum, m) => sum + m.days, 0)
  const before = months.slice(0, calendar.month).reduce((sum, m) => sum + m.days, 0)
  const sinceNewYear = before + calendar.day - 1 + Math.floor(minutes / 1440)
  let left = sinceNewYear % yearLength
  let month = 0
  while (left >= months[month].days) left -= months[month++].days
  const [day, time] = plain.split(', ')
  return `${left + 1} ${months[month].name} ${calendar.year + Math.floor(sinceNewYear / yearLength)}, ${time} (${day})`
}

// What campaign.json should hold after a change: its current fields, known or not, with the change applied.
export function mergeCampaign(raw: unknown, change: Partial<Campaign>): Record<string, unknown> {
  const next: Record<string, unknown> = { ...(raw as Record<string, unknown> | null) }
  // A change that does not set the time leaves the file's value alone, even one that is no number.
  if (change.gameMinutes != null || next.gameMinutes === undefined) next.gameMinutes = Math.max(0, Math.floor(Number(change.gameMinutes))) || 0
  if (typeof change.weather === 'string') {
    const weather = change.weather.trim().slice(0, MAX_WEATHER)
    if (weather) next.weather = weather
    else delete next.weather
  }
  if (change.calendar === null) delete next.calendar
  else if (change.calendar !== undefined) {
    const calendar = readCalendar(change.calendar)
    if (!calendar) throw new Error('That calendar is not valid.')
    next.calendar = calendar
  }
  return next
}
