import { useState } from 'react'
import { netWorthHistory } from '../../../core/src/balances.js'
import { formatDay } from '../../../core/src/dates.js'
import { accountBalance, summary } from '../../../core/src/ledger.js'
import { formatCents } from '../../../core/src/money.js'
import type { Account } from '../../../core/src/types.js'
import { updateAccount } from '../../../data/accounts.js'
import { SPENDABLE_KINDS, TRACKED_KINDS } from '../lib/accountFields.js'
import { useApp } from '../lib/app.js'
import { accountsInOrder } from '../lib/listOrder.js'
import { useSave } from '../lib/useSave.js'
import { AccountForm } from '../ui/AccountForm.js'
import { AccountSummary } from '../ui/AccountSummary.js'
import { BalanceForm } from '../ui/BalanceForm.js'
import { TextField } from '../ui/fields.js'
import { Form, SaveError } from '../ui/Form.js'
import { Title } from '../ui/Title.js'

const GROUPS = [
  { name: 'Money to give jobs', kinds: SPENDABLE_KINDS },
  { name: 'Net worth only', kinds: TRACKED_KINDS },
]

export function Accounts() {
  const { data, readOnly } = useApp()
  const { ledger } = data
  const [adding, setAdding] = useState(false)
  const accounts = accountsInOrder(ledger.accounts)
  const archived = accounts.filter((a) => a.archived)
  const close = () => setAdding(false)
  return (
    <>
      <div className="title-row">
        <Title>Accounts</Title>
        {!adding && (
          <button className="button outline" disabled={readOnly} onClick={() => setAdding(true)}>
            Add an account
          </button>
        )}
      </div>
      {adding && (
        <section className="card" aria-label="New account">
          <AccountForm onDone={close} onCancel={close} />
        </section>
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
                    <AccountCard key={a.id} account={a} />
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
                    <ArchiveButton account={a} />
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

function AccountCard({ account }: { account: Account }) {
  const { data, readOnly } = useApp()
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
          onClick={() => setChanging(!changing)}
        >
          {changing ? 'Close' : 'Change'}
        </button>
      </div>
      {changing && (
        <div className="changes">
          <BalanceForm account={account} />
          <RenameForm account={account} />
          {isEmpty ? <ArchiveButton account={account} /> : <p className="hint">An account can be archived once its balance is zero.</p>}
        </div>
      )}
    </li>
  )
}

function RenameForm({ account }: { account: Account }) {
  const { db } = useApp()
  const save = useSave()
  const [name, setName] = useState(account.name)
  const [error, setError] = useState<string>()
  function submit(): boolean {
    const isBlank = name.trim() === ''
    setError(isBlank ? 'Give the account a name.' : undefined)
    if (!isBlank) void save.run({ set: () => updateAccount(db, account.id, { name: name.trim() }) })
    return !isBlank
  }
  return (
    <Form save={save} submit="Save name" onSubmit={submit} quiet>
      <TextField label="Name" value={name} onChange={setName} error={error} />
    </Form>
  )
}

function ArchiveButton({ account }: { account: Account }) {
  const { db, readOnly } = useApp()
  const save = useSave()
  return (
    <>
      <button
        className="button text"
        aria-label={`${account.archived ? 'Bring back' : 'Archive'} ${account.name}`}
        disabled={readOnly || save.busy}
        onClick={() => void save.run({ set: () => updateAccount(db, account.id, { archived: !account.archived }) })}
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
