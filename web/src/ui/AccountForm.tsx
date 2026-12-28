import { useState } from 'react'
import { SPENDABLE_KINDS, TRACKED_KINDS } from '../../../core/src/ledger.js'
import { addAccount, updateAccount } from '../../../data/accounts.js'
import type { Account, AccountKind } from '../../../core/src/types.js'
import {
  asksHowPaid, emptyAccountFields, fieldsOf, isOwed, KIND_NAMES, readAccountFields, REVERSED_LABELS, type AccountFields, type FieldErrors,
} from '../lib/accountFields.js'
import { useApp } from '../lib/app.js'
import { useSave } from '../lib/useSave.js'
import { useTypedNotice } from '../lib/useTypedNotice.js'
import { CheckField, RadioField, SelectField, TextField } from './fields.js'
import { Form } from './Form.js'

interface Props {
  /** Changes this account's starting figures instead of adding one. Only right before anything has happened on it. */
  account?: Account
  /** Runs once it is saved, with the name it has now. */
  onDone: (name: string) => void
  onCancel?: () => void
  /** Another button on the page is the main one. */
  quiet?: boolean
  /** Told whether the form holds anything not saved yet. */
  onTyped?: (typed: boolean) => void
}

const amountLabel = (kind: AccountKind): string => {
  if (kind === 'card') return 'How much do you owe on it?'
  if (kind === 'loan') return 'How much is left to pay?'
  return TRACKED_KINDS.includes(kind) ? 'How much is it worth?' : 'How much is in it?'
}

export function AccountForm({ account, onDone, onCancel, quiet, onTyped }: Props) {
  const { db, today } = useApp()
  const save = useSave()
  const [fields, setFields] = useState<AccountFields>(() => (account ? fieldsOf(account) : emptyAccountFields()))
  const [errors, setErrors] = useState<FieldErrors>({})
  const change = (part: Partial<AccountFields>) => setFields((now) => ({ ...now, ...part }))
  const { kind } = fields
  const start = account ? fieldsOf(account) : emptyAccountFields()
  // Choosing a kind alone loses nothing worth asking about.
  const isTyped = JSON.stringify({ ...fields, kind: start.kind }) !== JSON.stringify(start)
  useTypedNotice(isTyped, onTyped)

  function submit(): boolean {
    const read = readAccountFields(fields)
    setErrors('errors' in read ? read.errors : {})
    if ('errors' in read) return false
    const { kind: _, ...figures } = read.value
    void save
      .run(
        account
          ? { set: () => updateAccount(db, account.id, figures) }
          : (key) => addAccount(db, { ...read.value, startDate: today }, key),
      )
      .then((saved) => {
        if (!saved) return
        setFields(emptyAccountFields(kind))
        onDone(figures.name)
      })
    return true
  }

  const cancel = onCancel && (
    <button type="button" className="button text" onClick={onCancel}>
      Cancel
    </button>
  )
  return (
    <Form save={save} submit={account ? 'Save' : 'Add account'} onSubmit={submit} actions={cancel} quiet={quiet}>
      {!account && (
        <SelectField
          label="What kind of account is it?"
          value={kind}
          onChange={(value) => change({ kind: value as AccountKind, reversed: false, paying: null, payingNow: '' })}
        >
          <optgroup label="Money to give jobs">
            {SPENDABLE_KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_NAMES[k]}
              </option>
            ))}
          </optgroup>
          <optgroup label="Net worth only">
            {TRACKED_KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_NAMES[k]}
              </option>
            ))}
          </optgroup>
        </SelectField>
      )}
      <TextField label="Name" value={fields.name} onChange={(name) => change({ name })} error={errors.name} />
      <TextField
        label={amountLabel(kind)}
        type="money"
        value={fields.amount}
        onChange={(amount) => change({ amount })}
        hint={isOwed(kind) ? 'Type what you owe as a plain number. Type 0 if it is paid off.' : 'What your bank shows right now.'}
        error={errors.amount}
      />
      {REVERSED_LABELS[kind] && (
        <CheckField label={REVERSED_LABELS[kind]} checked={fields.reversed} onChange={(reversed) => change({ reversed })} />
      )}
      {asksHowPaid(fields) && (
        <RadioField
          legend="How are you paying it off?"
          options={[
            { value: 'now', label: "I'm paying it all now", hint: 'The full amount is set aside from your free money.' },
            { value: 'over_time', label: "I'm paying it off over time", hint: 'It stays out of your free money, and can have its own job.' },
            { value: 'some', label: "I'm doing some of each" },
          ]}
          value={fields.paying}
          onChange={(paying) => change({ paying })}
          error={errors.paying}
        />
      )}
      {asksHowPaid(fields) && fields.paying === 'some' && (
        <TextField
          label="How much are you paying now?"
          type="money"
          value={fields.payingNow}
          onChange={(payingNow) => change({ payingNow })}
          hint="The rest is paid over time."
          error={errors.payingNow}
        />
      )}
    </Form>
  )
}
