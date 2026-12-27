import { useState, type ReactNode } from 'react'
import { accountBalance, balanceDate, SPENDABLE_KINDS } from '../../../core/src/ledger.js'
import { formatCents } from '../../../core/src/money.js'
import type { Account, Cents } from '../../../core/src/types.js'
import { enterBalance } from '../../../data/accounts.js'
import { loadLedger } from '../../../data/loadLedger.js'
import { correctBalance } from '../../../data/writes.js'
import { isOwed, REVERSED_LABELS, runsReversed, signedBalance } from '../lib/accountFields.js'
import { useApp } from '../lib/app.js'
import { readMoney } from '../lib/typedMoney.js'
import { useSave } from '../lib/useSave.js'
import { CheckField, TextField } from './fields.js'
import { Form } from './Form.js'

/**
 * Sets what an account holds now. On an everyday account the difference becomes a transaction the person
 * can see; on one that only counts towards net worth it is a newly entered balance.
 */
export function BalanceForm({ account, onSaved, actions }: { account: Account; onSaved?: (balance: Cents) => void; actions?: ReactNode }) {
  const { db, data, today } = useApp()
  const { id, kind } = account
  const save = useSave()
  const [amount, setAmount] = useState('')
  // Until they say, it runs the way it does now.
  const [chosen, setReversed] = useState<boolean | null>(null)
  const reversed = chosen ?? runsReversed(kind, accountBalance(data.ledger, id))
  const [error, setError] = useState<string>()
  const isSpendable = SPENDABLE_KINDS.includes(kind)

  function submit(): boolean {
    const read = readMoney(amount)
    setError('problem' in read ? read.problem : undefined)
    if ('problem' in read) return false
    const balance = signedBalance({ kind, reversed }, read.cents)
    let changed = true
    // The database works out the difference, so it is right even if another device has changed the balance.
    const correct = async (key: string) => {
      changed = (await correctBalance(db, { accountId: id, balance, date: balanceDate(data.ledger, id, today), key })) !== 0
    }
    const enter = async () => {
      const now = await loadLedger(db)
      changed = accountBalance(now, id) !== balance
      if (changed) await enterBalance(db, { accountId: id, date: balanceDate(now, id, today), balance })
    }
    void save
      .run(isSpendable ? correct : { set: enter })
      .then((saved) => {
        if (!saved) return
        if (!changed) return setError(`It's already ${formatCents(Math.abs(balance))}, so there is nothing to change.`)
        setAmount('')
        setReversed(null)
        onSaved?.(balance)
      })
    return true
  }

  return (
    <Form save={save} submit="Save balance" onSubmit={submit} quiet actions={actions}>
      <TextField
        label={isOwed(kind) ? 'What do you owe now?' : 'What is the balance now?'}
        type="money"
        value={amount}
        onChange={setAmount}
        hint={isSpendable ? 'The difference is added as a "Balance adjustment" with no job, so your free money changes too.' : undefined}
        error={error}
      />
      {REVERSED_LABELS[kind] && <CheckField label={REVERSED_LABELS[kind]} checked={reversed} onChange={setReversed} />}
    </Form>
  )
}
