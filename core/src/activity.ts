import { isTracked } from './ledger.js'
import type { Ledger, Txn } from './types.js'

/** Whether a row is everyday money coming or going, so that a job for it matters. */
export function hasJobs(l: Ledger, t: Txn): boolean {
  if (!t.counted || t.transferId !== null || t.adjustment) return false
  const account = l.accounts.find((a) => a.id === t.accountId)
  return account !== undefined && !isTracked(account.kind)
}

/** A purchase with some part that has no job. Money in arrives with none, so it never needs one. */
export const needsJob = (l: Ledger, t: Txn): boolean =>
  t.amount < 0 && t.splits.some((s) => s.jobId === null && s.amount !== 0) && hasJobs(l, t)

/** Needs a job, or nobody has said yet that what was imported or worked out for it is right. */
export const needsCheck = (l: Ledger, t: Txn): boolean => (!t.confirmed && hasJobs(l, t)) || needsJob(l, t)

/**
 * What its date and account make of a row, before anything else about it is known. `inStart` matters on the account's
 * first day: whether the starting balance had it already.
 */
export function placeOf(l: Ledger, { accountId, date, inStart }: { accountId: string; date: string; inStart: boolean }) {
  const account = l.accounts.find((a) => a.id === accountId)
  const isFirstDay = account?.startDate === date
  const counted = account !== undefined && (isFirstDay ? !inStart : date > account.startDate)
  return { account, isFirstDay, isHistory: account !== undefined && date !== '' && date < account.startDate, counted, hasJobs: counted && !isTracked(account.kind) }
}
