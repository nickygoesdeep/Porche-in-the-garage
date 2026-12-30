import { needsCheck, needsJob } from '../../../core/src/activity.js'
import { inNewestOrder } from '../../../core/src/activityList.js'
import { oneBankName } from '../../../core/src/review.js'
import type { Cents, Ledger, Txn } from '../../../core/src/types.js'

/** Rows from one merchant that can be given a job together. */
export interface CheckGroup {
  key: string
  /** As the newest row has it. Blank when the bank gave no name. */
  merchant: string
  /** What the bank calls them, for a rule. Null when it has more than one name for them. */
  bankName: string | null
  /** Newest first. */
  rows: Txn[]
  total: Cents
  /** The one job they all have already, null when they are money in with none, undefined when it is still to choose. */
  jobId: string | null | undefined
  /** A single row already split between jobs: it can only be confirmed as it is, or opened. */
  isSplit: boolean
}

/** Whether a row already has its job, from a rule or an AI, and only needs someone to say it is right. */
export const isPicked = (l: Ledger, t: Txn): boolean => !t.confirmed && needsCheck(l, t) && !needsJob(l, t) && t.splits.some((s) => s.jobId !== null)

/** Whether these rows all have their job already, so that they can be said to be right as they are. */
export const haveJob = (group: CheckGroup): boolean => group.isSplit || typeof group.jobId === 'string'

/** Everything to check, by merchant, whoever was paid last first. `skip` holds the ids of rows asked about elsewhere. */
export function checkGroups(l: Ledger, skip: Set<string>): CheckGroup[] {
  const groups = new Map<string, Txn[]>()
  for (const t of inNewestOrder(l.txns.filter((row) => !skip.has(row.id) && needsCheck(l, row)))) {
    const isAlone = t.merchant === '' || t.splits.length > 1
    const key = isAlone ? t.id : `${t.amount < 0 ? 'out' : 'in'} ${t.merchant.toLowerCase()}`
    groups.set(key, groups.get(key) ?? []).get(key)!.push(t)
  }
  return [...groups].map(([key, rows]) => {
    const jobIds = new Set(rows.map((t) => t.splits[0]!.jobId))
    const only = jobIds.size === 1 ? [...jobIds][0]! : undefined
    return {
      key,
      merchant: rows[0]!.merchant,
      bankName: oneBankName(rows),
      rows,
      total: rows.reduce((sum, t) => sum + t.amount, 0),
      jobId: only === null && rows[0]!.amount < 0 ? undefined : only,
      isSplit: rows[0]!.splits.length > 1,
    }
  })
}
