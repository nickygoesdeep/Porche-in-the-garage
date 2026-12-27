import { firstOfNextMonth } from './dates.js'
import { isTracked } from './ledger.js'
import type { Cents, Ledger } from './types.js'

export interface MonthFlow {
  /** `YYYY-MM` */
  month: string
  moneyIn: Cents
  /** Positive. */
  moneyOut: Cents
  difference: Cents
}

/**
 * Money in and out of everyday accounts and cards, by month, newest first, including history from before an
 * account started. A refund is money in. Moves between the person's own accounts, balance adjustments and
 * starting balances are neither. Months with nothing in them are there too, so the list has no gaps.
 */
export function cashFlow(l: Ledger): MonthFlow[] {
  const everyday = new Set(l.accounts.filter((a) => !isTracked(a.kind)).map((a) => a.id))
  const months = new Map<string, { moneyIn: Cents; moneyOut: Cents }>()
  for (const t of l.txns) {
    if (t.transferId !== null || t.adjustment || !everyday.has(t.accountId)) continue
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
