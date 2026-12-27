import { expect, it } from 'vitest'
import { APP_NAME } from '../../core/src/config.js'
import { calendarFile } from '../../web/src/lib/calendarFile.js'

const now = new Date('2027-01-04T03:30:15.250Z')
const file = (over: Partial<Parameters<typeof calendarFile>[0]> = {}) => calendarFile({ firstDay: '2027-01-10', address: 'https://garage.test/check-in', id: 'aaaa-1111', now, ...over })
/** Undoes the folding of long lines. */
const lines = (text: string) => text.replace(/\r\n[ \t]/g, '').split('\r\n')

it('is one all-day event that repeats every week on the chosen day', () => {
  const found = lines(file())
  expect(found[0]).toBe('BEGIN:VCALENDAR')
  expect(found).toEqual(expect.arrayContaining(['VERSION:2.0', 'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20270110', 'DTEND;VALUE=DATE:20270111', 'RRULE:FREQ=WEEKLY;BYDAY=SU', 'END:VEVENT']))
  expect(found.slice(-2)).toEqual(['END:VCALENDAR', ''])
  expect(found.filter((l) => l === 'BEGIN:VEVENT')).toHaveLength(1)
})

it.each([
  ['2027-01-10', 'SU'], ['2027-01-11', 'MO'], ['2027-01-12', 'TU'], ['2027-01-13', 'WE'], ['2027-01-14', 'TH'], ['2027-01-15', 'FR'], ['2027-01-16', 'SA'],
  // The clocks change on these.
  ['2027-03-14', 'SU'], ['2027-11-07', 'SU'],
])('%s repeats on %s', (firstDay, day) => {
  expect(lines(file({ firstDay }))).toContain(`RRULE:FREQ=WEEKLY;BYDAY=${day}`)
  expect(lines(file({ firstDay }))).toContain(`DTSTART;VALUE=DATE:${firstDay.replaceAll('-', '')}`)
})

it('names a date and never a time, so no timezone or clock change can move the day', () => {
  const event = file().split('BEGIN:VEVENT')[1]!
  expect(event).not.toMatch(/TZID|DTSTART:|DTEND:|VTIMEZONE/)
  // The only moment in it says when the file was made, in UTC as the format asks.
  expect(event.match(/\d{8}T\d{6}Z/g)).toEqual(['20270104T033015Z'])
  expect(lines(event)).toContain('DTSTAMP:20270104T033015Z')
})

it('replaces the last one when the day changes, instead of adding a second', () => {
  const of = (text: string, name: string) => lines(text).find((l) => l.startsWith(`${name}:`))!.slice(name.length + 1)
  const later = file({ firstDay: '2027-01-14', now: new Date('2027-01-05T00:00:00Z') })
  expect(of(later, 'UID')).toBe(of(file(), 'UID'))
  expect(of(file(), 'UID')).toMatch(/^\S+@garage\.test$/)
  // Two people can share a calendar, and each keeps their own.
  expect(of(file({ id: 'bbbb-2222' }), 'UID')).not.toBe(of(file(), 'UID'))
  expect(Number(of(later, 'SEQUENCE'))).toBeGreaterThan(Number(of(file(), 'SEQUENCE')))
  expect(Number(of(later, 'SEQUENCE'))).toBeLessThan(2 ** 31)
})

it('ends every line the right way, folds long ones by bytes, and escapes text', () => {
  const text = file({ address: `https://garage.test/${'é'.repeat(90)},;\\` })
  expect(text.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/)
  for (const line of text.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75)
  expect(text).not.toContain('\uFFFD')
  const description = lines(text).find((l) => l.startsWith('DESCRIPTION:'))!
  expect(description).toContain(`${'é'.repeat(90)}\\,\\;\\\\`)
})

it('is a plain event to add, not a message from one calendar to another', () => {
  expect(file()).not.toContain('METHOD')
})

it('says nothing about money', () => {
  const said = file()
  expect(lines(said)).toContain(`SUMMARY:${APP_NAME} check-in`)
  expect(said).not.toMatch(/\$/)
})
