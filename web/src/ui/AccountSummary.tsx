import { accountBalance, carriedDebt } from '../../../core/src/ledger.js'
import { formatCents } from '../../../core/src/money.js'
import type { Account } from '../../../core/src/types.js'
import { isOwed, KIND_NAMES } from '../lib/accountFields.js'
import { useApp } from '../lib/app.js'

/** An account's name, kind and balance, with money owed said in words. */
export function AccountSummary({ account }: { account: Account }) {
  const { ledger } = useApp().data
  const { id, kind } = account
  const balance = accountBalance(ledger, id)
  const overTime = kind === 'card' ? carriedDebt(ledger, id) : 0
  const amount =
    isOwed(kind) && balance > 0 ? `${formatCents(balance)} in credit`
    : balance < 0 ? `You owe ${formatCents(-balance)}`
    : formatCents(balance)
  return (
    <div className="account-summary">
      <div>
        <h3>{account.name}</h3>
        <p className="hint">{KIND_NAMES[kind]}</p>
      </div>
      <div>
        <p className="amount">{amount}</p>
        {overTime > 0 && <p className="hint">{formatCents(overTime)} of it over time</p>}
      </div>
    </div>
  )
}
