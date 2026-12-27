import { APP_NAME } from '../../../core/src/config.js'
import { addDays, dayOfWeek } from '../../../core/src/dates.js'

const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
const MOST_BYTES = 75

const compact = (date: string): string => date.replaceAll('-', '')

const escaped = (text: string): string => text.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n')

/** Lines longer than 75 bytes continue on the next, after a space. No character is ever cut in two. */
function fold(line: string): string {
  const size = (text: string) => new TextEncoder().encode(text).length
  const parts = ['']
  for (const character of line) {
    if (size(parts.at(-1)! + character) > MOST_BYTES) parts.push(' ')
    parts[parts.length - 1] += character
  }
  return parts.join('\r\n')
}

/**
 * A weekly reminder as an iCalendar file. `firstDay` is the next check-in, and it repeats on that day of the week.
 * It is an all-day event, which has a date but no time, so it is on the same day in every timezone and through every
 * clock change. The id is always the same and `SEQUENCE` always grows, so that adding it again after changing the day
 * moves the reminder instead of making another. Calendars are often shared, so there is nothing about money in it.
 */
export function calendarFile({ firstDay, address, now }: { firstDay: string; address: string; now: Date }): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//${APP_NAME}//Check-in//EN`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:weekly-check-in@${new URL(address).hostname}`,
    `SEQUENCE:${Math.floor(now.getTime() / 60_000)}`,
    `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d+/g, '')}`,
    `DTSTART;VALUE=DATE:${compact(firstDay)}`,
    `DTEND;VALUE=DATE:${compact(addDays(firstDay, 1))}`,
    `RRULE:FREQ=WEEKLY;BYDAY=${DAYS[dayOfWeek(firstDay)]}`,
    `SUMMARY:${escaped(`${APP_NAME} check-in`)}`,
    `DESCRIPTION:${escaped(`About three minutes. ${address}`)}`,
    'TRANSP:TRANSPARENT',
    // Nine in the morning, wherever the person is.
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escaped(`${APP_NAME} check-in`)}`,
    'TRIGGER:PT9H',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ]
  return lines.map((line) => `${fold(line)}\r\n`).join('')
}
