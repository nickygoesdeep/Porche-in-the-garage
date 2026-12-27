import { describe, expect, it } from 'vitest'
import { clockIn, isSameClock, timezoneGroups, timezoneName } from '../../web/src/lib/timezones.js'

const JANUARY = new Date('2027-01-10T18:00:00Z')

describe('timezones', () => {
  it('are named by their place', () => {
    expect(['America/Chicago', 'America/New_York', 'America/Indiana/Knox', 'UTC'].map(timezoneName)).toEqual(['Chicago', 'New York', 'Knox, Indiana', 'UTC'])
    expect(clockIn('Asia/Tokyo', JANUARY)).toMatch(/^3:00\sAM$/)
  })

  it('are all offered once, with the one in use even if the browser does not list it', () => {
    const all = timezoneGroups(['America/Chicago', 'Asia/Calcutta', 'UTC']).flatMap((g) => g.timezones)
    expect(new Set(all).size).toBe(all.length)
    expect(all).toEqual(expect.arrayContaining(['America/Chicago', 'Asia/Calcutta', 'UTC', 'Pacific/Honolulu']))
  })

  it('are the same only when their clocks agree all year', () => {
    expect(isSameClock('Asia/Calcutta', 'Asia/Kolkata', JANUARY)).toBe(true)
    expect(isSameClock('America/New_York', 'America/Detroit', JANUARY)).toBe(true)
    // The same time in January, and not in July.
    expect(isSameClock('America/Denver', 'America/Phoenix', JANUARY)).toBe(false)
    expect(isSameClock('America/Chicago', 'Asia/Tokyo', JANUARY)).toBe(false)
  })
})
