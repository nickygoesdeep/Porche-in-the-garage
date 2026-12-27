import { withEdit } from '../../../core/src/changes.js'
import { cardCreditPart } from '../../../core/src/transfers.js'
import type { Ledger, Txn } from '../../../core/src/types.js'
import type { GivenJobs } from '../../../data/writes.js'
import { toSplits } from './txnFields.js'

/**
 * One job, or none, for each of these rows. Money back on a card pays its new charges first, so each such
 * row is worked out with the earlier ones already in place.
 */
export function giveJob(l: Ledger, rows: Txn[], jobId: string | null): GivenJobs[] {
  let after = l
  return rows
    .toSorted((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map((txn) => {
      const { accountId, amount, date, counted } = txn
      const debtPortion = cardCreditPart(after, { accountId, amount, date }, { without: [txn.id], countsOnStart: counted })
      const splits = toSplits([{ jobId, amount: Math.abs(amount) - debtPortion }], debtPortion, amount < 0 ? -1 : 1)
      if (debtPortion > 0) after = withEdit(after, txn.id, { splits, debtPortion })
      return { txn, splits, debtPortion }
    })
}

/** The ledger once rows have been given their jobs. */
export function withJobs(l: Ledger, given: GivenJobs[]): Ledger {
  const byId = new Map(given.map((g) => [g.txn.id, g]))
  return {
    ...l,
    txns: l.txns.map((t) => {
      const g = byId.get(t.id)
      return g ? { ...t, splits: g.splits, debtPortion: g.debtPortion ?? t.debtPortion } : t
    }),
  }
}

/** Says that rows are right as they are. */
export const asTheyAre = (rows: Txn[]): GivenJobs[] => rows.map((txn) => ({ txn, splits: txn.splits, debtPortion: txn.debtPortion }))
