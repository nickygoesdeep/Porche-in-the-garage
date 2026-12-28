import { accountBalance, isOnSameDayBalance } from '../../../core/src/ledger.js'
import { formatCents } from '../../../core/src/money.js'
import type { Account, Ledger } from '../../../core/src/types.js'
import { balanceWords } from './accountFields.js'

export interface SameDayBalance {
  account: Account
  date: string
  /** "you'll owe $400" */
  becomes: string
}

/** The balances entered for the same day that rows new or changed in `after` count on top of, and what each becomes. */
export function sameDayBalances(before: Ledger, after: Ledger): SameDayBalance[] {
  const changed = after.txns.filter((t) => !before.txns.includes(t) && isOnSameDayBalance(after, t))
  return changed.map(({ accountId, date }) => {
    const account = after.accounts.find((a) => a.id === accountId)!
    const balance = accountBalance(after, accountId)
    return { account, date, becomes: balance < 0 ? `you'll owe ${formatCents(-balance)}` : `it becomes ${balanceWords(account.kind, balance)}` }
  })
}
