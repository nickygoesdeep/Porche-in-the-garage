import { useState } from 'react'
import { balanceCorrection } from '../../../core/src/balances.js'
import { accountBalance } from '../../../core/src/ledger.js'
import { formatCents } from '../../../core/src/money.js'
import type { Account, Cents } from '../../../core/src/types.js'
import { enterBalance } from '../../../data/accounts.js'
import { addTxns } from '../../../data/writes.js'
import { isOwed, REVERSED_LABELS, signedBalance, SPENDABLE_KINDS } from '../lib/accountFields.js'
import { useApp } from '../lib/app.js'
import { readMoney } from '../lib/typedMoney.js'
import { useSave } from '../lib/useSave.js'
import { CheckField, TextField } from './fields.js'
import { Form } from './Form.js'

/**
 * Sets what an account holds now. On an everyday account the difference becomes a transaction the person
 * can see; on one that only counts towards net worth it is a newly entered balance.
 */
export function BalanceForm({ account }: { account: Account }) {
  const { db, data, today } = useApp()
  const { id, kind } = account
  const save = useSave()
  const [amount, setAmount] = useState('')
  const [reversed, setReversed] = useState(false)
  const [error, setError] = useState<string>()
  const isSpendable = SPENDABLE_KINDS.includes(kind)

  const saveBalance = (balance: Cents) => (key: string) => {
    if (!isSpendable) return enterBalance(db, { accountId: id, date: today, balance })
    const { amount: difference, debtPortion } = balanceCorrection(data.ledger, id, balance)
    const text = 'Balance adjustment'
    // Dated today, which can be the day the account starts. It counts even then: it isn't history.
    const row = { accountId: id, date: today, amount: difference, description: text, merchant: text, confirmed: true, counted: true, debtPortion }
    return addTxns(db, [row], key)
  }

  function submit(): boolean {
    const read = readMoney(amount)
    if ('problem' in read) {
      setError(read.problem)
      return false
    }
    const balance = signedBalance({ kind, reversed }, read.cents)
    if (balance === accountBalance(data.ledger, id)) {
      setError(`It's already ${formatCents(Math.abs(balance))}, so there is nothing to change.`)
      return false
    }
    setError(undefined)
    void save.run(saveBalance(balance)).then((saved) => {
      if (saved) setAmount('')
    })
    return true
  }

  return (
    <Form save={save} submit="Save balance" onSubmit={submit} quiet>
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
