import { firstOfNextMonth } from './dates.js'
import { isTracked } from './ledger.js'
import type { Cents, Ledger, Txn } from './types.js'

export interface MonthFlow {
  /** `YYYY-MM` */
  month: string
  moneyIn: Cents
  /** Positive. */
  moneyOut: Cents
  difference: Cents
}

/** Whether a row is money in or out of the everyday accounts and cards. */
function countsIn(l: Ledger): (t: Txn) => boolean {
  const everyday = new Set(l.accounts.filter((a) => !isTracked(a.kind)).map((a) => a.id))
  return (t) => t.transferId === null && !t.adjustment && everyday.has(t.accountId)
}

/** The possible transfers with a side that `cashFlow` counts, in one month (`YYYY-MM`) if given. */
export function pairsInFlow<P extends { out: Txn; in: Txn }>(l: Ledger, pairs: P[], month = ''): P[] {
  const counts = countsIn(l)
  return pairs.filter((p) => [p.out, p.in].some((t) => counts(t) && t.date.startsWith(month)))
}

/**
 * Money in and out of everyday accounts and cards, by month, newest first, including history from before an
 * account started. A refund is money in. Moves between the person's own accounts, balance adjustments and
 * starting balances are neither. Months with nothing in them are there too, so the list has no gaps.
 */
export function cashFlow(l: Ledger): MonthFlow[] {
  const months = new Map<string, { moneyIn: Cents; moneyOut: Cents }>()
  for (const t of l.txns.filter(countsIn(l))) {
    const month = t.date.slice(0, 7)
    const sums = months.get(month) ?? { moneyIn: 0, moneyOut: 0 }
    if (t.amount > 0) sums.moneyIn += t.amount
    else sums.moneyOut -= t.amount
    months.set(month, sums)
  }
  const inOrder = [...months.keys()].toSorted()
  const flows: MonthFlow[] = []
  for (let month = inOrder[0]; month !== undefined && month <= inOrder.at(-1)!; month = firstOfNextMonth(`${month}-01`).slice(0, 7)) {
    const { moneyIn, moneyOut } = months.get(month) ?? { moneyIn: 0, moneyOut: 0 }
    flows.push({ month, moneyIn, moneyOut, difference: moneyIn - moneyOut })
  }
  return flows.reverse()
}
