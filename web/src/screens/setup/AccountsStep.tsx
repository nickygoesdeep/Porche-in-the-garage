import { useState } from 'react'
import { removeAccount } from '../../../../data/accounts.js'
import { accountsInOrder } from '../../../../core/src/listOrder.js'
import type { Account } from '../../../../core/src/types.js'
import { useApp } from '../../lib/app.js'
import { useSave } from '../../lib/useSave.js'
import { AccountForm } from '../../ui/AccountForm.js'
import { AccountSummary } from '../../ui/AccountSummary.js'
import { SaveError } from '../../ui/Form.js'
import { Icon } from '../../ui/Icon.js'
import { Title } from '../../ui/Title.js'
import type { StepProps } from '../Setup.js'

export function AccountsStep({ onNext }: StepProps) {
  const accounts = accountsInOrder(useApp().data.ledger.accounts)
  const [adding, setAdding] = useState(accounts.length === 0)
  /** Forms holding something not saved yet, by account id, or `new`. */
  const [typed, setTyped] = useState<string[]>([])
  const [asked, setAsked] = useState(false)
  const noteTyped = (form: string) => (isTyped: boolean) => {
    setAsked(false)
    setTyped((now) => (isTyped ? [...now, form] : now.filter((f) => f !== form)))
  }
  return (
    <>
      <Title>Add your accounts</Title>
      <p className="lead">Start with what your bank shows today. Nothing here connects to your bank or moves money.</p>
      <ul className="cards">
        {accounts.map((account) => (
          <AccountRow key={account.id} account={account} onTyped={noteTyped(account.id)} />
        ))}
      </ul>
      {adding || accounts.length === 0 ? (
        <section className="card" aria-label="New account">
          <AccountForm onDone={() => undefined} quiet={accounts.length > 0} onTyped={noteTyped('new')} />
        </section>
      ) : (
        <button className="button outline" onClick={() => setAdding(true)}>
          Add another account
        </button>
      )}
      {accounts.length > 0 && (
        <>
          {asked && typed.length > 0 && (
            <p role="alert" className="warning">
              <Icon name="warning" />
              <span>There's an account still in the form. Save it first, or continue without it.</span>
            </p>
          )}
          <div className="actions">
            <button className="button" onClick={() => (typed.length > 0 ? setAsked(true) : onNext())}>
              Continue
            </button>
            {asked && typed.length > 0 && (
              <button className="button text" onClick={onNext}>
                Continue without it
              </button>
            )}
          </div>
        </>
      )}
    </>
  )
}

/** Nothing has happened on the account yet, so its starting figures can still be changed or taken away. */
function AccountRow({ account, onTyped }: { account: Account; onTyped: (typed: boolean) => void }) {
  const { db, readOnly } = useApp()
  const save = useSave()
  const [changing, setChanging] = useState(false)
  const close = () => setChanging(false)
  return (
    <li className="card">
      <AccountSummary account={account} />
      {changing ? (
        <AccountForm account={account} onDone={close} onCancel={close} quiet onTyped={onTyped} />
      ) : (
        <div className="row-actions">
          <button className="button text" aria-label={`Change ${account.name}`} onClick={() => setChanging(true)}>
            Change
          </button>
          <button
            className="button text"
            aria-label={`Remove ${account.name}`}
            disabled={readOnly || save.busy}
            onClick={() => void save.run({ set: () => removeAccount(db, account.id) })}
          >
            Remove
          </button>
        </div>
      )}
      <SaveError save={save} />
    </li>
  )
}
