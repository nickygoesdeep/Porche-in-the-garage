import { useState } from 'react'
import { removeAccount } from '../../../../data/accounts.js'
import type { Account } from '../../../../core/src/types.js'
import { useApp } from '../../lib/app.js'
import { accountsInOrder } from '../../lib/listOrder.js'
import { useSave } from '../../lib/useSave.js'
import { AccountForm } from '../../ui/AccountForm.js'
import { AccountSummary } from '../../ui/AccountSummary.js'
import { SaveError } from '../../ui/Form.js'
import { Title } from '../../ui/Title.js'
import type { StepProps } from '../Setup.js'

export function AccountsStep({ onNext }: StepProps) {
  const accounts = accountsInOrder(useApp().data.ledger.accounts)
  const [adding, setAdding] = useState(accounts.length === 0)
  return (
    <>
      <Title>Add your accounts</Title>
      <p className="lead">Start with what your bank shows today. Nothing here connects to your bank or moves money.</p>
      <ul className="cards">
        {accounts.map((account) => (
          <AccountRow key={account.id} account={account} />
        ))}
      </ul>
      {adding || accounts.length === 0 ? (
        <section className="card" aria-label="New account">
          <AccountForm onDone={() => undefined} quiet={accounts.length > 0} />
        </section>
      ) : (
        <button className="button outline" onClick={() => setAdding(true)}>
          Add another account
        </button>
      )}
      {accounts.length > 0 && (
        <div className="actions">
          <button className="button" onClick={onNext}>
            Continue
          </button>
        </div>
      )}
    </>
  )
}

/** Nothing has happened on the account yet, so its starting figures can still be changed or taken away. */
function AccountRow({ account }: { account: Account }) {
  const { db, readOnly } = useApp()
  const save = useSave()
  const [changing, setChanging] = useState(false)
  const close = () => setChanging(false)
  return (
    <li className="card">
      <AccountSummary account={account} />
      {changing ? (
        <AccountForm account={account} onDone={close} onCancel={close} quiet />
      ) : (
        <div className="row-actions">
          <button className="button text" aria-label={`Change ${account.name}`} onClick={() => setChanging(true)}>
            Change
          </button>
          <button
            className="button text"
            aria-label={`Remove ${account.name}`}
            disabled={readOnly || save.busy}
            onClick={() => void save.run(() => removeAccount(db, account.id))}
          >
            Remove
          </button>
        </div>
      )}
      <SaveError save={save} />
    </li>
  )
}
