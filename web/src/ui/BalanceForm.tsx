import { useRef, useState } from 'react'
import { balanceCorrection } from '../../../core/src/balances.js'
import { accountBalance } from '../../../core/src/ledger.js'
import { formatCents } from '../../../core/src/money.js'
import type { Account, Cents } from '../../../core/src/types.js'
import { enterBalance } from '../../../data/accounts.js'
import { loadLedger } from '../../../data/loadLedger.js'
import { addTxns, type NewTxn } from '../../../data/writes.js'
import { isOwed, REVERSED_LABELS, runsReversed, signedBalance, SPENDABLE_KINDS } from '../lib/accountFields.js'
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
  // Until they say, it runs the way it does now.
  const [chosen, setReversed] = useState<boolean | null>(null)
  const reversed = chosen ?? runsReversed(kind, accountBalance(data.ledger, id))
  const [error, setError] = useState<string>()
  const lastTry = useRef<{ balance: Cents; row: NewTxn } | null>(null)
  const isSpendable = SPENDABLE_KINDS.includes(kind)

  /** Returns false when the account already holds that much. */
  async function setBalance(balance: Cents, isRetry: boolean, key: string): Promise<boolean> {
    // The reply to the last try may have been lost after it was saved, so the very same row goes again.
    if (isRetry && lastTry.current?.balance === balance) {
      await addTxns(db, [lastTry.current.row], key)
      return true
    }
    lastTry.current = null
    // What is on screen may be out of date, which would make the difference wrong.
    const ledger = await loadLedger(db)
    if (balance === accountBalance(ledger, id)) return false
    if (!isSpendable) {
      await enterBalance(db, { accountId: id, date: today, balance })
      return true
    }
    const { amount: difference, debtPortion } = balanceCorrection(ledger, id, balance)
    const text = 'Balance adjustment'
    // Dated today, which can be the day the account starts. It counts even then: it isn't history.
    const row = { accountId: id, date: today, amount: difference, description: text, merchant: text, confirmed: true, counted: true, debtPortion }
    lastTry.current = { balance, row }
    await addTxns(db, [row], key)
    return true
  }

  function submit(): boolean {
    const read = readMoney(amount)
    setError('problem' in read ? read.problem : undefined)
    if ('problem' in read) return false
    const balance = signedBalance({ kind, reversed }, read.cents)
    const isRetry = save.canRetry
    let changed = true
    void save
      .run(async (key) => {
        changed = await setBalance(balance, isRetry, key)
      })
      .then((saved) => {
        if (!saved) return
        if (!changed) return setError(`It's already ${formatCents(Math.abs(balance))}, so there is nothing to change.`)
        setAmount('')
        setReversed(null)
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
