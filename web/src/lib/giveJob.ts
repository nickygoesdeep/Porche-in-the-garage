import { withEdit } from '../../../core/src/changes.js'
import { cardCreditPart } from '../../../core/src/transfers.js'
import type { Cents, Ledger, Txn } from '../../../core/src/types.js'
import type { GivenJobs } from '../../../data/writes.js'
import { toSplits } from './txnFields.js'

/**
 * Gives each row the job `jobOf` says. Money back on a card pays its new charges first, and what comes off the old
 * balance goes to no job, so each such row is worked out with the earlier ones already in place. A split row keeps
 * its parts, unless they no longer fit what comes off the old balance: then the person has to open it.
 */
function give(l: Ledger, rows: Txn[], jobOf: (t: Txn) => string | null, keepsParts: (t: Txn) => boolean): { given: GivenJobs[]; toOpen: Txn[] } {
  let after = l
  const given: GivenJobs[] = []
  const toOpen: Txn[] = []
  for (const txn of rows.toSorted((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))) {
    const { accountId, amount, date, counted } = txn
    const debtPortion = cardCreditPart(after, { accountId, amount, date }, { without: [txn.id], countsOnStart: counted })
    if (keepsParts(txn) && debtPortion !== txn.debtPortion) {
      toOpen.push(txn)
      continue
    }
    const splits = keepsParts(txn) ? txn.splits : toSplits([{ jobId: jobOf(txn), amount: Math.abs(amount) - debtPortion }], debtPortion, amount < 0 ? -1 : 1)
    if (debtPortion !== txn.debtPortion) after = withEdit(after, txn.id, { splits, debtPortion })
    given.push({ txn, splits, debtPortion })
  }
  return { given, toOpen }
}

/** One job, or none, for each of these rows. */
export const giveJob = (l: Ledger, rows: Txn[], jobId: string | null): GivenJobs[] => give(l, rows, () => jobId, () => false).given

/** Says that the jobs these rows have already are right. `toOpen` are split rows that can't be confirmed as they are. */
export const confirmJobs = (l: Ledger, rows: Txn[]): { given: GivenJobs[]; toOpen: Txn[] } =>
  give(l, rows, (t) => t.splits.find((s) => s.jobId !== null)?.jobId ?? null, isSplitUp)

/** Whether a row is for more than one thing. What came off an old balance is a part of its own, for no job. */
function isSplitUp(t: Txn): boolean {
  const parts = t.splits.filter((s) => s.jobId !== null || Math.abs(s.amount) > t.debtPortion)
  return parts.length > 1
}

/** The database stops anything that takes 8 seconds, so many rows are saved a step at a time. */
const MOST_AT_ONCE = 500

/** What to save, in steps, in the same order: each row was worked out with the ones before it in place. */
export const inSteps = (given: GivenJobs[]): GivenJobs[][] =>
  Array.from({ length: Math.ceil(given.length / MOST_AT_ONCE) }, (_, i) => given.slice(i * MOST_AT_ONCE, (i + 1) * MOST_AT_ONCE))

/** How much of what is being saved comes off old card balances, by account. */
export function oldBalanceParts(given: GivenJobs[]): { accountId: string; amount: Cents }[] {
  const sums = new Map<string, Cents>()
  for (const { txn, debtPortion = 0 } of given) if (debtPortion > 0) sums.set(txn.accountId, (sums.get(txn.accountId) ?? 0) + debtPortion)
  return [...sums].map(([accountId, amount]) => ({ accountId, amount }))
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
