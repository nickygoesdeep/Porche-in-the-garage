import { splitCardCredit } from './cards.js'
import { addDays, firstOfNextMonth } from './dates.js'
import { accountBalance, carriedDebt, summary } from './ledger.js'
import type { Cents, Ledger } from './types.js'

/**
 * The transaction that brings a spendable account to `balance`. On a card it is used like a purchase
 * or a payment: owing more is new charges, and owing less comes off new charges first.
 */
export function balanceCorrection(l: Ledger, accountId: string, balance: Cents): { amount: Cents; debtPortion: Cents } {
  const current = accountBalance(l, accountId)
  const amount = balance - current
  const isCard = l.accounts.some((a) => a.id === accountId && a.kind === 'card')
  if (!isCard || amount <= 0) return { amount, debtPortion: 0 }
  return { amount, debtPortion: splitCardCredit(amount, 0 - current, carriedDebt(l, accountId)).debtPart }
}

/** Net worth from only what was dated on or before that day. An account counts from its start date. */
function netWorthOn(l: Ledger, date: string): Cents {
  const accounts = l.accounts.filter((a) => a.startDate <= date)
  const counts = (r: { accountId: string; date: string }) => r.date <= date && accounts.some((a) => a.id === r.accountId)
  return summary({ accounts, snapshots: l.snapshots.filter(counts), txns: l.txns.filter(counts), jobs: [], assignments: [] })
    .netWorth
}

/** Net worth on the first account's start date, at each month end since, and today, oldest first. */
export function netWorthHistory(l: Ledger, today: string): { date: string; netWorth: Cents }[] {
  const first = l.accounts.map((a) => a.startDate).toSorted()[0]
  if (first === undefined) return []
  const now = { date: today, netWorth: summary(l).netWorth }
  // Someone who set up just after midnight and then flew west can be a day behind their own start date.
  if (first >= today) return [now]
  const dates = new Set([first])
  for (let end = addDays(firstOfNextMonth(first), -1); end < today; end = addDays(firstOfNextMonth(addDays(end, 1)), -1)) {
    dates.add(end)
  }
  return [...[...dates].map((date) => ({ date, netWorth: netWorthOn(l, date) })), now]
}
