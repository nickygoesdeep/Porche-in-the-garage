import { accountBalance, carriedDebt } from '../../../core/src/ledger.js'
import type { Account } from '../../../core/src/types.js'
import { KIND_NAMES } from '../lib/accountFields.js'
import { exact } from '../lib/amounts.js'
import { useApp } from '../lib/app.js'
import { Balance } from './Balance.js'

/** An account's name, kind and balance, with money owed as a minus to see and in words to hear. */
export function AccountSummary({ account }: { account: Account }) {
  const { ledger } = useApp().data
  const { id, kind } = account
  const balance = accountBalance(ledger, id)
  const overTime = kind === 'card' ? carriedDebt(ledger, id) : 0
  return (
    <div className="account-summary">
      <div>
        <h3>{account.name}</h3>
        <p className="hint">{KIND_NAMES[kind]}</p>
      </div>
      <div>
        <p className="amount">
          <Balance kind={kind} balance={balance} />
        </p>
        {overTime > 0 && <p className="hint">{exact(overTime)} of it over time</p>}
      </div>
    </div>
  )
}
