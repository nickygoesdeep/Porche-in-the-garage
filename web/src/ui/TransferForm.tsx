import { useState } from 'react'
import { accountsInOrder } from '../../../core/src/listOrder.js'
import { debtJobOf } from '../../../core/src/transfers.js'
import type { Ledger, Txn } from '../../../core/src/types.js'
import { saveTransfer, updateTransfer } from '../../../data/writes.js'
import { useApp } from '../lib/app.js'
import {
  defaultName, emptyTransferFields, fieldsOfTransfer, outlineOf, readTransferFields, transferPatch, withTransfer, type TransferErrors, type TransferFields,
} from '../lib/transferFields.js'
import { moneyText } from '../lib/typedMoney.js'
import { useSave } from '../lib/useSave.js'
import { WillDo } from './EffectList.js'
import { CheckField, SelectField, TextField } from './fields.js'
import { Form } from './Form.js'
import { JobSelect } from './JobSelect.js'
import { OnSameDay } from './OnSameDay.js'

interface Props {
  /** The transfer to change: money out, then money in. Without one, this adds a new transfer. */
  seen?: [Txn, Txn]
  /** Told the figures from before the save. */
  onSaved: (before: Ledger) => void
  onCancel: () => void
}

/** Records or changes a move between two of the person's own accounts, card and loan payments included. */
export function TransferForm({ seen, onSaved, onCancel }: Props) {
  const { db, data, today } = useApp()
  const { ledger } = data
  const save = useSave()
  const accounts = accountsInOrder(ledger.accounts).filter((a) => !a.archived)
  const nameOf = (id: string) => ledger.accounts.find((a) => a.id === id)?.name ?? 'an account'
  const [typed, setTyped] = useState<Partial<TransferFields>>({})
  const fields = { ...(seen ? fieldsOfTransfer(ledger, seen) : emptyTransferFields(today)), ...typed }
  const [tried, setTried] = useState(false)
  const change = (part: Partial<TransferFields>) => setTyped((before) => ({ ...before, ...part }))
  const { plan, asksIfInStart, mostDebt, choice } = outlineOf(ledger, fields, seen)
  const read = readTransferFields(ledger, fields, today, seen)
  // A new transfer is saved with one answer for both sides. Once it is there, each can have its own.
  const asksOnce = !seen && asksIfInStart.from && asksIfInStart.to
  const answer = (side: 'fromInStart' | 'toInStart', inStart: boolean) => change(seen ? { [side]: inStart } : { fromInStart: inStart, toInStart: inStart })
  const inStartOf = (id: string) => `It was already in the balance ${nameOf(id)} started with`
  const isDebt = ['card', 'loan'].includes(ledger.accounts.find((a) => a.id === fields.to)?.kind ?? '')

  // Shown once they have tried to save, and gone as soon as each is put right.
  const found: TransferErrors = 'errors' in read ? read.errors : {}
  const errors = tried ? found : {}

  const after = 'value' in read ? withTransfer(ledger, fields, read.value, seen) : null

  function submit(): boolean {
    setTried(true)
    if ('errors' in read) return false
    const { value } = read
    const step = seen
      ? { set: () => updateTransfer(db, seen, transferPatch(ledger, seen, fields, value)) }
      : (key: string) => saveTransfer(db, { ...value, key })
    void save.run(step).then((saved) => saved && onSaved(ledger))
    return true
  }

  const accountOptions = (placeholder: string) => (
    <>
      <option value="">{placeholder}</option>
      {accounts.map((a) => (
        <option key={a.id} value={a.id}>
          {a.name}
        </option>
      ))}
    </>
  )
  return (
    <Form
      save={save}
      submit={seen ? 'Save' : 'Add it'}
      onSubmit={submit}
      actions={
        <button type="button" className="button text" onClick={onCancel}>
          Cancel
        </button>
      }
    >
      <p className="hint">This only writes down a move you've already made. It doesn't move any real money.</p>
      {seen ? (
        <p>
          From {nameOf(fields.from)} to {nameOf(fields.to)}. Both sides change together.
        </p>
      ) : (
        <div className="field-row">
          <SelectField label="From" value={fields.from} onChange={(from) => change({ from })} error={errors.from}>
            {accountOptions('Choose an account')}
          </SelectField>
          <SelectField label="To" value={fields.to} onChange={(to) => change({ to, choice: null, debtPart: null })} error={errors.to}>
            {accountOptions('Choose an account')}
          </SelectField>
        </div>
      )}
      <div className="field-row">
        <TextField label="Amount" type="money" value={fields.amount} onChange={(amount) => change({ amount })} error={errors.amount} />
        <TextField label="Date" type="date" value={fields.date} onChange={(date) => change({ date })} error={errors.date} />
      </div>
      {asksOnce ? (
        <CheckField
          label="It was already in the balances both accounts started with"
          checked={fields.fromInStart && fields.toInStart}
          onChange={(inStart) => answer('fromInStart', inStart)}
        />
      ) : (
        <>
          {asksIfInStart.from && <CheckField label={inStartOf(fields.from)} checked={fields.fromInStart} onChange={(inStart) => answer('fromInStart', inStart)} />}
          {asksIfInStart.to && <CheckField label={inStartOf(fields.to)} checked={fields.toInStart} onChange={(inStart) => answer('toInStart', inStart)} />}
        </>
      )}
      {plan && mostDebt > 0 && (
        <TextField
          label={`How much of it pays off the old balance on ${nameOf(fields.to)}?`}
          type="money"
          value={fields.debtPart ?? moneyText(plan.inDebtPortion)}
          onChange={(debtPart) => change({ debtPart })}
          hint={
            typeof plan.jobs === 'string'
              ? 'New charges are paid first, then the balance you are paying over time.'
              : debtJobOf(ledger, fields.to)
                ? `New charges are paid first. This part comes out of the job for paying off ${nameOf(fields.to)}.`
                : `New charges are paid first. There's no job for paying off ${nameOf(fields.to)}, so this part comes out of your free money.`
          }
          // Said at once, because the figures below go once it is too much.
          error={found.debtPart}
        />
      )}
      {plan?.jobs === 'any' && (
        <JobSelect
          label={isDebt ? 'Which job does the payment come from?' : `${nameOf(fields.to)} only counts towards net worth. Which job does the money come from?`}
          value={choice}
          onChange={(job) => change({ choice: job })}
          error={errors.choice}
        />
      )}
      <TextField
        label="What to call it"
        value={fields.description}
        onChange={(description) => change({ description })}
        hint={`Leave it blank for "${defaultName(ledger, fields.to)}".`}
      />
      {after && <OnSameDay after={after} />}
      {after && <WillDo after={after} />}
    </Form>
  )
}
