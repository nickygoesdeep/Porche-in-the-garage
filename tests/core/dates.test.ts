import { describe, expect, it } from 'vitest'
import { addDays, addMonths, daysBetween, formatDay, formatDueDay, monthsBetween, todayIn } from '../../core/src/dates.js'
import { formatCents } from '../../core/src/money.js'

describe('dates', () => {
  it('adds days across months, years, leap days and clock changes', () => {
    expect(addDays('2025-12-30', 14)).toBe('2026-01-13')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01')
    expect(addDays('2026-03-07', 2)).toBe('2026-03-09')
    expect(addDays('2026-01-01', -7)).toBe('2025-12-25')
  })

  it('adds months, falling back to the last day of a short month', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29')
    expect(addMonths('2026-01-31', 2)).toBe('2026-03-31')
    expect(addMonths('2026-01-15', -1)).toBe('2025-12-15')
    expect(addMonths('2028-02-29', 12)).toBe('2029-02-28')
  })

  it('counts days, whatever the clocks do', () => {
    expect(daysBetween('2025-12-29', '2026-01-01')).toBe(3)
    expect(daysBetween('2026-03-01', '2026-04-01')).toBe(31)
    expect(daysBetween('2026-01-03', '2026-01-01')).toBe(-2)
  })

  it('counts calendar months', () => {
    expect(monthsBetween('2025-12-26', '2026-04-01')).toBe(4)
    expect(monthsBetween('2026-04-01', '2026-03-31')).toBe(-1)
  })

  it('names a day, with the year only when it is more than 300 days away', () => {
    expect(formatDay('2026-01-01', '2025-12-26')).toBe('Jan 1')
    expect(formatDay('2026-10-22', '2025-12-26')).toBe('Oct 22')
    expect(formatDay('2026-10-23', '2025-12-26')).toBe('Oct 23, 2026')
    expect(formatDay('2025-03-01', '2025-12-26')).toBe('Mar 1')
    expect(formatDay('2025-02-28', '2025-12-26')).toBe('Feb 28, 2025')
  })

  it('writes a due date with its year unless that is this year and still to come', () => {
    const say = (date: string) => formatDueDay(date, '2026-06-15')
    expect(say('2026-06-15')).toBe('Jun 15')
    expect(say('2026-12-31')).toBe('Dec 31')
    expect(say('2026-06-14')).toBe('Jun 14, 2026')
    expect(say('2027-01-01')).toBe('Jan 1, 2027')
    expect(say('2025-12-31')).toBe('Dec 31, 2025')
    expect(formatDueDay('2027-06-01', '2026-12-29')).not.toBe(formatDueDay('2026-06-01', '2026-12-29'))
  })
})

describe('todayIn', () => {
  it("is the user's own date, not the server's", () => {
    const now = new Date('2026-12-27T05:00:00Z')
    expect(todayIn('America/Los_Angeles', now)).toBe('2026-12-26')
    expect(todayIn('UTC', now)).toBe('2026-12-27')
    expect(todayIn('Pacific/Auckland', new Date('2026-12-31T12:00:00Z'))).toBe('2027-01-01')
  })

  it('changes at local midnight on both sides of a clock change', () => {
    expect(todayIn('America/Los_Angeles', new Date('2026-03-08T07:59:59Z'))).toBe('2026-03-07')
    expect(todayIn('America/Los_Angeles', new Date('2026-03-08T08:00:00Z'))).toBe('2026-03-08')
    expect(todayIn('America/Los_Angeles', new Date('2026-03-09T06:59:59Z'))).toBe('2026-03-08')
    expect(todayIn('America/Los_Angeles', new Date('2026-03-09T07:00:00Z'))).toBe('2026-03-09')
  })

  it('refuses a timezone that does not exist', () => {
    expect(() => todayIn('Mars/Olympus', new Date('2026-12-27T05:00:00Z'))).toThrow(RangeError)
    expect(() => todayIn('', new Date('2026-12-27T05:00:00Z'))).toThrow(RangeError)
  })
})

describe('formatCents', () => {
  it.each([
    [20000, '$200'],
    [120450, '$1,204.50'],
    [-3800, '-$38'],
    [5, '$0.05'],
    [-5, '-$0.05'],
    [0, '$0'],
    [123456789, '$1,234,567.89'],
  ])('%i is %s', (cents, text) => {
    expect(formatCents(cents)).toBe(text)
  })
})
