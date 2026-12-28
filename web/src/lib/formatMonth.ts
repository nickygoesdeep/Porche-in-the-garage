import { monthName } from '../../../core/src/dates.js'

/** "December", or "December 2025" for a month in another year. */
export const formatMonth = (month: string, today: string): string => {
  const name = monthName(`${month}-01`)
  return month.slice(0, 4) === today.slice(0, 4) ? name : `${name} ${month.slice(0, 4)}`
}
