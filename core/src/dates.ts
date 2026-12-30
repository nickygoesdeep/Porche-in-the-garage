/** Calendar maths on `YYYY-MM-DD` strings, in UTC so no timezone or clock change can shift a day. */

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

/** `month` counts from 1. */
function parts(date: string): { year: number; month: number; day: number } {
  return { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)), day: Number(date.slice(8, 10)) }
}

const fromUtc = (ms: number): string => new Date(ms).toISOString().slice(0, 10)

/** The date it is for the user at that moment. Throws if the timezone doesn't exist. */
export function todayIn(timezone: string, now: Date): string {
  const format = new Intl.DateTimeFormat('en-US', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' })
  const found = Object.fromEntries(format.formatToParts(now).map(({ type, value }) => [type, value]))
  return `${found.year}-${found.month}-${found.day}`
}

/** 0 is Sunday. */
export const dayOfWeek = (date: string): number => new Date(date).getUTCDay()

export function addDays(date: string, days: number): string {
  const { year, month, day } = parts(date)
  return fromUtc(Date.UTC(year, month - 1, day + days))
}

/** Days from one date to another; negative when the second is earlier. */
export function daysBetween(from: string, to: string): number {
  return (Date.parse(to) - Date.parse(from)) / 86_400_000
}

/** The same day of the month, or the last day of a month too short to have it. */
export function addMonths(date: string, months: number): string {
  const { year, month, day } = parts(date)
  const lastDay = new Date(Date.UTC(year, month + months, 0)).getUTCDate()
  return fromUtc(Date.UTC(year, month - 1 + months, Math.min(day, lastDay)))
}

/** Calendar months from one date to another, ignoring the days: Dec 26 to Apr 1 is 4. */
export function monthsBetween(from: string, to: string): number {
  const a = parts(from)
  const b = parts(to)
  return (b.year - a.year) * 12 + b.month - a.month
}

/** "January" */
export const monthName = (date: string): string => MONTHS[parts(date).month - 1]!

export const firstOfNextMonth = (date: string): string => addMonths(`${date.slice(0, 7)}-01`, 1)

const NEEDS_YEAR_DAYS = 300

/** "Jan 1", or "Jan 1, 2028" when that is more than 300 days from today, before or after. */
export function formatDay(date: string, today: string): string {
  const { year, day } = parts(date)
  const far = date > addDays(today, NEEDS_YEAR_DAYS) || date < addDays(today, -NEEDS_YEAR_DAYS)
  return `${monthName(date).slice(0, 3)} ${day}${far ? `, ${year}` : ''}`
}

/** A due date the person is asked to decide on: "Jun 1", or "Jun 1, 2027" when that is another year or already past. */
export function formatDueDay(date: string, today: string): string {
  const { year, day } = parts(date)
  const goesWithoutSaying = date >= today && year === parts(today).year
  return `${monthName(date).slice(0, 3)} ${day}${goesWithoutSaying ? '' : `, ${year}`}`
}
