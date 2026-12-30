import { useState } from 'react'
import { netWorthHistory } from '../../../core/src/balances.js'
import { formatDay } from '../../../core/src/dates.js'
import { accountBalance, SPENDABLE_KINDS, summary, TRACKED_KINDS } from '../../../core/src/ledger.js'
import { accountsInOrder } from '../../../core/src/listOrder.js'
import { formatCents } from '../../../core/src/money.js'
import type { Account } from '../../../core/src/types.js'
import { updateAccount } from '../../../data/accounts.js'
import { useApp } from '../lib/app.js'
import { savedBalance } from '../lib/accountFields.js'
import { usePanel } from '../lib/usePanel.js'
import { useSaid } from '../lib/useSaid.js'
import { useSave } from '../lib/useSave.js'
import { AccountForm } from '../ui/AccountForm.js'
import { AccountSummary } from '../ui/AccountSummary.js'
import { BalanceForm } from '../ui/BalanceForm.js'
import { TextField } from '../ui/fields.js'
import { Form, SaveError } from '../ui/Form.js'
import { Notices } from '../ui/Notices.js'
import { Panel } from '../ui/Panel.js'
import { Said } from '../ui/Said.js'
import { Title } from '../ui/Title.js'

const GROUPS = [
  { name: 'Money to give jobs', kinds: SPENDABLE_KINDS },
  { name: 'Net worth only', kinds: TRACKED_KINDS },
]

export function Accounts() {
  const { data, readOnly } = useApp()
  const { ledger } = data
  const panel = usePanel<'add'>()
  const { said, say, clear } = useSaid()
  const accounts = accountsInOrder(ledger.accounts)
  const archived = accounts.filter((a) => a.archived)
  return (
    <>
      <div className="title-row">
        <Title>Accounts</Title>
        {panel.open !== 'add' && (
          <button {...panel.opener('add')} className="button outline" disabled={readOnly} onClick={() => (clear(), panel.show('add'))}>
            Add an account
          </button>
        )}
      </div>
      <Notices />
      <Said said={said} />
      {panel.open === 'add' && (
        <Panel title="New account">
          <AccountForm onDone={(name) => (say(`${name} is added.`), panel.show(null))} onCancel={() => panel.show(null)} />
        </Panel>
      )}
      <div className="accounts">
        <div>
          {GROUPS.map(({ name, kinds }) => {
            const open = accounts.filter((a) => !a.archived && kinds.includes(a.kind))
            if (open.length === 0) return null
            return (
              <section key={name}>
                <h2>{name}</h2>
                <ul className="cards">
                  {open.map((a) => (
                    <AccountCard key={a.id} account={a} onArchived={() => say(`${a.name} is archived.`)} />
                  ))}
                </ul>
              </section>
            )
          })}
          {archived.length > 0 && (
            <section>
              <h2>Archived</h2>
              <ul className="cards">
                {archived.map((a) => (
                  <li key={a.id} className="card">
                    <h3>{a.name}</h3>
                    <ArchiveButton account={a} onSaved={() => say(`${a.name} is back.`)} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <NetWorth />
      </div>
    </>
  )
}

function AccountCard({ account, onArchived }: { account: Account; onArchived: () => void }) {
  const { data, readOnly } = useApp()
  const { said, say, clear } = useSaid()
  const [changing, setChanging] = useState(false)
  const isEmpty = accountBalance(data.ledger, account.id) === 0
  return (
    <li className="card">
      <AccountSummary account={account} />
      <div className="row-actions">
        <button
          className="button text"
          aria-label={`${changing ? 'Close' : 'Change'} ${account.name}`}
          aria-expanded={changing}
          disabled={readOnly && !changing}
          onClick={() => (clear(), setChanging(!changing))}
        >
          {changing ? 'Close' : 'Change'}
        </button>
      </div>
      <Said said={said} />
      {changing && (
        <div className="changes">
          <BalanceForm account={account} onSaved={(balance) => say(savedBalance(account, balance))} />
          <RenameForm account={account} onSaved={(name) => say(`It's called ${name} now.`)} />
          {isEmpty ? <ArchiveButton account={account} onSaved={onArchived} /> : <p className="hint">An account can be archived once its balance is zero.</p>}
        </div>
      )}
    </li>
  )
}

function RenameForm({ account, onSaved }: { account: Account; onSaved: (name: string) => void }) {
  const { db } = useApp()
  const save = useSave()
  const [name, setName] = useState(account.name)
  const [error, setError] = useState<string>()
  function submit(): boolean {
    const typed = name.trim()
    const isBlank = typed === ''
    setError(isBlank ? 'Give the account a name.' : undefined)
    if (!isBlank) void save.run({ set: () => updateAccount(db, account.id, { name: typed }) }).then((saved) => saved && onSaved(typed))
    return !isBlank
  }
  return (
    <Form save={save} submit="Save name" onSubmit={submit} quiet>
      <TextField label="Name" value={name} onChange={setName} error={error} />
    </Form>
  )
}

/** The account moves to another list, taking this button with it, so the screen says what was done. */
function ArchiveButton({ account, onSaved }: { account: Account; onSaved: () => void }) {
  const { db, readOnly } = useApp()
  const save = useSave()
  return (
    <>
      <button
        className="button text"
        aria-label={`${account.archived ? 'Bring back' : 'Archive'} ${account.name}`}
        disabled={readOnly || save.busy}
        onClick={() => void save.run({ set: () => updateAccount(db, account.id, { archived: !account.archived }) }).then((saved) => saved && onSaved())}
      >
        {account.archived ? 'Bring back' : 'Archive'}
      </button>
      <SaveError save={save} />
    </>
  )
}

const RECENT_MONTHS = 12

function NetWorth() {
  const { data, today } = useApp()
  const history = netWorthHistory(data.ledger, today).slice(-RECENT_MONTHS).reverse()
  return (
    <section className="card net-worth" aria-labelledby="net-worth">
      <h2 id="net-worth">Net worth</h2>
      <p className="amount large">{formatCents(summary(data.ledger).netWorth)}</p>
      <p className="hint">Everything you have, less everything you owe.</p>
      {history.length > 1 ? (
        <table>
          <caption>Over time. An account counts from the day you added it.</caption>
          <tbody>
            {history.map(({ date, netWorth }) => (
              <tr key={date}>
                <th scope="row">{date === today ? 'Today' : formatDay(date, today)}</th>
                <td>{formatCents(netWorth)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="hint">Its history starts today and grows from here.</p>
      )}
    </section>
  )
}
