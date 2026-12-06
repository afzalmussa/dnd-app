import { describe, expect, it } from 'vitest'
import { campaignDate, mergeCampaign, parseMonths, readCalendar, type Calendar } from '../../src/shared/rules/calendar'

const months = [{ name: 'A', days: 10 }, { name: 'B', days: 1 }, { name: 'C', days: 20 }]
const calendar: Calendar = { months, year: 5, month: 0, day: 9 }
const day = (n: number, c: Calendar = calendar) => campaignDate({ gameMinutes: 0, calendar: c }, (n - 1) * 1440)

describe('campaignDate', () => {
  it('counts through months and years from the date of Day 1', () => {
    expect(day(1)).toBe('9 A 5, 00:00 (Day 1)')
    expect(day(3)).toBe('1 B 5, 00:00 (Day 3)')
    expect(day(4)).toBe('1 C 5, 00:00 (Day 4)')
    expect(day(2 + 31)).toBe('10 A 6, 00:00 (Day 33)')
    expect(campaignDate({ gameMinutes: 0, calendar }, 570)).toBe('9 A 5, 09:30 (Day 1)')
  })
  it('wraps the day after the last day of the year', () => {
    const last = { months, year: 5, month: 2, day: 20 }
    expect(day(1, last)).toBe('20 C 5, 00:00 (Day 1)')
    expect(day(2, last)).toBe('1 A 6, 00:00 (Day 2)')
  })
  it('shows the day number without a calendar', () => {
    expect(campaignDate(null, 1440 + 90)).toBe('Day 2, 01:30')
    expect(campaignDate({ gameMinutes: 0 }, 0)).toBe('Day 1, 00:00')
  })
})

describe('parseMonths', () => {
  it('reads names and days, with commas, CRLF and blank lines', () => {
    expect(parseMonths('Frost 30\r\n\r\nHigh Feast, 1\r\nThaw,28\r\n')).toEqual({
      months: [{ name: 'Frost', days: 30 }, { name: 'High Feast', days: 1 }, { name: 'Thaw', days: 28 }],
      problems: []
    })
  })
  it('reports lines it cannot use', () => {
    const { problems } = parseMonths(`Frost 30\nThaw\nLong 1001\n${'x'.repeat(41)} 3`)
    expect(problems).toHaveLength(3)
    expect(problems[0]).toContain('Line 2')
    expect(parseMonths('\n').problems).toHaveLength(1)
    expect(parseMonths('M 1\n'.repeat(101)).problems).toHaveLength(1)
  })
})

describe('readCalendar', () => {
  it('accepts a good calendar', () => expect(readCalendar(calendar)).toEqual(calendar))
  it('rejects a bad one', () => {
    for (const bad of [
      null, 'x', {}, { ...calendar, months: [] }, { ...calendar, months: [{ name: 'A', days: 0 }] },
      { ...calendar, months: [{ name: ' ', days: 5 }] }, { ...calendar, months: [{ name: 'A', days: 2.5 }] },
      { ...calendar, day: 11 }, { ...calendar, day: 0 }, { ...calendar, month: 3 }, { ...calendar, year: 1.5 }
    ]) expect(readCalendar(bad)).toBeNull()
  })
})

describe('mergeCampaign', () => {
  const file = { gameMinutes: 5, calendar, weather: 'Fog', extra: 1 }
  it('changes only what is given', () => {
    expect(mergeCampaign(file, { gameMinutes: 60 })).toEqual({ ...file, gameMinutes: 60 })
    expect(mergeCampaign(file, { weather: ' Snow ' })).toEqual({ ...file, weather: 'Snow' })
  })
  it('cleans the values', () => {
    expect(mergeCampaign(null, { gameMinutes: -3.7 })).toEqual({ gameMinutes: 0 })
    expect(mergeCampaign(file, { weather: 'w'.repeat(300) }).weather).toBe('w'.repeat(200))
    expect(mergeCampaign(file, { weather: '' })).not.toHaveProperty('weather')
  })
  it('removes the calendar only when asked, and refuses a bad one', () => {
    expect(mergeCampaign(file, { calendar: null })).toEqual({ gameMinutes: 5, weather: 'Fog', extra: 1 })
    expect(() => mergeCampaign(file, { calendar: { ...calendar, day: 99 } })).toThrow()
  })
  it('leaves a game time it cannot use as it is, unless the change sets one', () => {
    expect(mergeCampaign({ gameMinutes: '90' }, { weather: 'Fog' })).toEqual({ gameMinutes: '90', weather: 'Fog' })
    expect(mergeCampaign({ gameMinutes: '90' }, { calendar: null })).toEqual({ gameMinutes: '90' })
    expect(mergeCampaign({ gameMinutes: '90' }, { gameMinutes: 0 })).toEqual({ gameMinutes: 0 })
    expect(mergeCampaign(null, { weather: 'Fog' })).toEqual({ gameMinutes: 0, weather: 'Fog' })
  })
  it('keeps a calendar in the file that this version cannot read', () => {
    expect(mergeCampaign({ gameMinutes: 1, calendar: { odd: true } }, { gameMinutes: 2 })).toEqual({ gameMinutes: 2, calendar: { odd: true } })
  })
})
