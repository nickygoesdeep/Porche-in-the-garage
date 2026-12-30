import { useState } from 'react'
import { removeAccount } from '../../../../data/accounts.js'
import { accountsInOrder } from '../../../../core/src/listOrder.js'
import type { Account } from '../../../../core/src/types.js'
import { useApp } from '../../lib/app.js'
import { usePanel, type PanelState } from '../../lib/usePanel.js'
import { useSaid, type SaidState } from '../../lib/useSaid.js'
import { useSave } from '../../lib/useSave.js'
import { AccountForm } from '../../ui/AccountForm.js'
import { AccountSummary } from '../../ui/AccountSummary.js'
import { SaveError } from '../../ui/Form.js'
import { Icon } from '../../ui/Icon.js'
import { Notices } from '../../ui/Notices.js'
import { Panel } from '../../ui/Panel.js'
import { Said } from '../../ui/Said.js'
import { Title } from '../../ui/Title.js'
import type { StepProps } from '../Setup.js'

export function AccountsStep({ onNext }: StepProps) {
  const accounts = accountsInOrder(useApp().data.ledger.accounts)
  const { said, say, clear } = useSaid()
  const panel = usePanel<string>()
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
      <Notices />
      <Said said={said} />
      {accounts.length > 0 && (
        <ul className="card rows stacked">
          {accounts.map((account) => (
            <AccountRow key={account.id} account={account} panel={panel} onTyped={noteTyped(account.id)} say={say} clear={clear} />
          ))}
        </ul>
      )}
      {adding || accounts.length === 0 ? (
        <section className="card new-account" aria-labelledby="new-account">
          <h2 id="new-account">New account</h2>
          <AccountForm onDone={(name) => say(`${name} is added.`)} quiet={accounts.length > 0} onTyped={noteTyped('new')} />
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
          <div className="actions end">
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

interface RowProps extends Pick<SaidState, 'say' | 'clear'> {
  account: Account
  panel: PanelState<string>
  onTyped: (typed: boolean) => void
}

/** Nothing has happened on the account yet, so its starting figures can still be changed or taken away. */
function AccountRow({ account, panel, onTyped, say, clear }: RowProps) {
  const { db, readOnly } = useApp()
  const save = useSave()
  const close = () => panel.show(null)
  return (
    <li>
      <AccountSummary account={account} />
      {panel.open === account.id ? (
        <Panel inset title={`Change ${account.name}`}>
          <AccountForm account={account} onDone={(name) => (say(`${name} is changed.`), close())} onCancel={close} quiet onTyped={onTyped} />
        </Panel>
      ) : (
        <div className="row-actions">
          <button {...panel.opener(account.id)} className="button text" aria-label={`Change ${account.name}`} onClick={() => (clear(), panel.show(account.id))}>
            Change
          </button>
          <button
            className="button text"
            aria-label={`Remove ${account.name}`}
            disabled={readOnly || save.busy}
            onClick={() => void save.run({ set: () => removeAccount(db, account.id) }).then((saved) => saved && say(`${account.name} is removed.`))}
          >
            Remove
          </button>
        </div>
      )}
      <SaveError save={save} />
    </li>
  )
}
