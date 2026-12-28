import { useState } from 'react'
import { NO_JOB } from '../../../core/src/activityList.js'
import { withEdit, withNew } from '../../../core/src/changes.js'
import { isTracked } from '../../../core/src/ledger.js'
import { formatDay } from '../../../core/src/dates.js'
import { placeOf } from '../../../core/src/activity.js'
import { accountsInOrder } from '../../../core/src/listOrder.js'
import { formatCents } from '../../../core/src/money.js'
import type { Ledger, Txn } from '../../../core/src/types.js'
import { addTxns, updateTxn } from '../../../data/writes.js'
import { useApp } from '../lib/app.js'
import { creditOf, emptyTxnFields, fieldsOfTxn, partsLeft, readTxnFields, type TxnErrors, type TxnFields } from '../lib/txnFields.js'
import { readMoney } from '../lib/typedMoney.js'
import { useSave } from '../lib/useSave.js'
import { WillDo } from './EffectList.js'
import { CheckField, RadioField, SelectField, TextField } from './fields.js'
import { Form } from './Form.js'
import { JobParts } from './JobParts.js'

interface Props {
  /** The row to change. Without one, this adds a new row. */
  txn?: Txn
  /** For a new row: which way the money went, and the account to begin with. */
  direction?: TxnFields['direction']
  accountId?: string
  /** Told the figures from before the save. */
  onSaved: (before: Ledger) => void
  onCancel: () => void
}

/** Adds or changes a purchase or money in, with the job or jobs it is for. */
export function TxnForm({ txn, direction = 'out', accountId, onSaved, onCancel }: Props) {
  const { db, data, today } = useApp()
  const { ledger } = data
  const save = useSave()
  const accounts = accountsInOrder(ledger.accounts).filter((a) => !a.archived)
  // What they left alone shows the row as it is now, also after a save is refused because it had changed.
  const now = txn ? fieldsOfTxn(ledger, txn) : { ...emptyTxnFields(accountId ?? accounts[0]?.id ?? '', today), direction }
  const [typed, setTyped] = useState<Partial<TxnFields>>({})
  const start = { ...now, ...typed }
  // Money in arrives with no job, and that is fine as it is. A purchase has to be given one, or told it has none.
  const isBlank = !txn && !typed.parts
  const fields = isBlank && start.direction === 'in' ? { ...start, parts: [{ choice: NO_JOB, amount: '' }] } : start
  const [tried, setTried] = useState(false)
  const change = (part: Partial<TxnFields>) => setTyped((before) => ({ ...before, ...part }))

  const { account, isFirstDay, isHistory, hasJobs } = placeOf(ledger, fields)
  const whole = readMoney(fields.amount)
  const { debtPortion, forJobs } = creditOf(ledger, fields, 'cents' in whole ? whole.cents : 0, txn)
  const read = readTxnFields(ledger, fields, today, txn)
  const after = 'value' in read ? (txn ? withEdit(ledger, txn.id, read.value) : withNew(ledger, read.value)) : null

  // Shown once they have tried to save, and gone as soon as each is put right.
  const errors: TxnErrors = tried && 'errors' in read ? read.errors : {}

  function submit(): boolean {
    setTried(true)
    if ('errors' in read) return false
    const { accountId: _, ...patch } = read.value
    const step = txn ? { set: () => updateTxn(db, txn.id, patch, txn) } : (key: string) => addTxns(db, [read.value], key)
    void save.run(step).then((saved) => saved && onSaved(ledger))
    return true
  }

  return (
    <Form
      save={save}
      submit={txn ? 'Save' : 'Add it'}
      onSubmit={submit}
      actions={
        <button type="button" className="button text" onClick={onCancel}>
          Cancel
        </button>
      }
    >
      {txn && (
        <RadioField
          legend="Which way did the money go?"
          options={[{ value: 'out', label: 'Out: I paid for something' }, { value: 'in', label: 'In: I was paid, or got money back' }]}
          value={fields.direction}
          onChange={(value) => change({ direction: value })}
        />
      )}
      <TextField
        label={fields.direction === 'out' ? 'Who did you pay?' : 'Who was it from?'}
        value={fields.name}
        onChange={(name) => change({ name })}
        error={errors.name}
      />
      <div className="field-row">
        <TextField label="Amount" type="money" value={fields.amount} onChange={(amount) => change({ amount })} error={errors.amount} />
        <TextField label="Date" type="date" value={fields.date} onChange={(date) => change({ date })} error={errors.date} />
      </div>
      {txn ? (
        <p className="hint">In {account?.name}. To move it to another account, delete it and add it there.</p>
      ) : (
        <SelectField label="Account" value={fields.accountId} onChange={(id) => change({ accountId: id })} error={errors.accountId}>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </SelectField>
      )}
      {isFirstDay && account && (
        <CheckField label={`It was already in the balance ${account.name} started with`} checked={fields.inStart} onChange={(inStart) => change({ inStart })} />
      )}
      {isHistory && account && (
        <p className="hint">
          {account.name} starts on {formatDay(account.startDate, today)}. Anything earlier is kept as history: it changes no balance and no job.
        </p>
      )}
      {account && isTracked(account.kind) && <p className="hint">{account.name} only counts towards net worth, so its money has no jobs.</p>}
      {debtPortion > 0 && (
        <p className="hint">
          {formatCents(debtPortion)} of this comes off the old balance on {account?.name}
          {forJobs > 0 ? `, so ${formatCents(forJobs)} can go back to a job.` : ', so none of it goes back to a job.'}
        </p>
      )}
      {hasJobs && (forJobs > 0 || 'problem' in whole || whole.cents === 0) && (
        <JobParts
          label={fields.direction === 'out' ? 'Which job is it for?' : 'Does it go straight to a job?'}
          parts={fields.parts}
          onChange={(parts) => change({ parts })}
          errors={errors}
          left={partsLeft(ledger, fields, txn)}
        />
      )}
      {after && <WillDo after={after} />}
    </Form>
  )
}
