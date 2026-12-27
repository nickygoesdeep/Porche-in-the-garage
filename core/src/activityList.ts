import { needsJob } from './activity.js'
import { formatCents } from './money.js'
import type { Ledger, Txn } from './types.js'

/** The choice for "No job yet" wherever a job is chosen. Job ids are never this. */
export const NO_JOB = 'none'

/** An empty text means any. `month` is `YYYY-MM`. */
export interface Filters {
  search: string
  account: string
  job: string
  month: string
  onlyNeedsJob: boolean
}
export const NO_FILTERS: Filters = { search: '', account: '', job: '', month: '', onlyNeedsJob: false }

/** Newest day first, and within a day what was added last. */
export const inNewestOrder = (txns: Txn[]): Txn[] => txns.toSorted(compareNewest)

/** Below zero when the first comes earlier in that order. */
export const compareNewest = (a: Place, b: Place): number =>
  compare(b.date, a.date) || compare(b.createdAt, a.createdAt) || compare(a.id, b.id)
/** All that says where a row comes. */
export type Place = Pick<Txn, 'date' | 'createdAt' | 'id'>

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

export function filterRows(l: Ledger, rows: Txn[], f: Filters): Txn[] {
  const words = f.search.trim().toLowerCase()
  const amount = words.replaceAll(',', '')
  return rows.filter(
    (t) =>
      (f.account === '' || t.accountId === f.account) &&
      (f.month === '' || t.date.startsWith(f.month)) &&
      (f.job === '' || (f.job === NO_JOB ? hasNoJob(t) : t.splits.some((s) => s.jobId === f.job))) &&
      (words === '' ||
        t.merchant.toLowerCase().includes(words) ||
        t.description.toLowerCase().includes(words) ||
        formatCents(t.amount).replaceAll(',', '').includes(amount)) &&
      (!f.onlyNeedsJob || needsJob(l, t)),
  )
}

const hasNoJob = (t: Txn): boolean => t.transferId === null && !t.adjustment && t.splits.some((s) => s.jobId === null)

/** The months that have rows, newest first. */
export const monthsOf = (txns: Txn[]): string[] => [...new Set(txns.map((t) => t.date.slice(0, 7)))].toSorted().reverse()
