import type { Change } from '../../../../core/src/aiSuggestions.js'
import { placeOf } from '../../../../core/src/activity.js'
import { accountsInOrder } from '../../../../core/src/listOrder.js'
import { useApp } from '../../lib/app.js'
import type { PartErrors, PartFields } from '../../lib/suggestionFields.js'
import { partsLeft } from '../../lib/txnFields.js'
import { RadioField, SelectField, TextField } from '../../ui/fields.js'
import { JobFormFields } from '../../ui/JobFormFields.js'
import { JobParts } from '../../ui/JobParts.js'
import { JobSelect } from '../../ui/JobSelect.js'

interface Props {
  change: Change
  fields: PartFields
  errors: PartErrors
  waitingJobs: ReadonlyMap<string, string>
  onChange: (fields: PartFields) => void
}

/** The fields for one suggested change. What kind of change it is stays as it was. */
export function EditPart({ change, fields, errors, waitingJobs, onChange }: Props) {
  const { ledger } = useApp().data
  if (fields.kind === 'job') {
    const { now } = fields
    const set = (part: Partial<typeof now>) => onChange({ ...fields, now: { ...now, ...part } })
    return (
      <div className="picked">
        <TextField label="Name" value={now.name} onChange={(name) => set({ name })} error={errors.name} />
        <JobFormFields fields={now} errors={errors} onChange={set} />
      </div>
    )
  }
  if (fields.kind === 'move') {
    const { now } = fields
    const set = (part: Partial<typeof now>) => onChange({ ...fields, now: { ...now, ...part } })
    return (
      <div className="picked">
        <div className="field-row">
          <JobSelect label="From" value={now.from} onChange={(from) => set({ from })} error={errors.from} waiting={waitingJobs} />
          <JobSelect label="To" value={now.to} onChange={(to) => set({ to })} error={errors.to} waiting={waitingJobs} />
        </div>
        <TextField label="Amount" type="money" value={now.amount} onChange={(amount) => set({ amount })} error={errors.amount} />
      </div>
    )
  }
  if (fields.kind === 'promise') {
    const { now } = fields
    const set = (part: Partial<typeof now>) => onChange({ ...fields, now: { ...now, ...part } })
    if (change.type === 'promise' && change.kind === 'own_words') {
      return <TextField label="What will you do?" value={now.text} onChange={(text) => set({ text })} error={errors.text} />
    }
    return <TextField label="Amount" type="money" value={now.amount} onChange={(amount) => set({ amount })} error={errors.amount} />
  }

  const { now } = fields
  const set = (part: Partial<typeof now>) => onChange({ ...fields, now: { ...now, ...part } })
  const txn = change.type === 'give_jobs' ? ledger.txns.find((t) => t.id === change.txnId) : undefined
  if (txn) {
    const left = partsLeft(ledger, now, txn)
    return <JobParts label="Which job is it for?" parts={now.parts} onChange={(parts) => set({ parts })} errors={errors} left={left} waiting={waitingJobs} />
  }
  const accounts = accountsInOrder(ledger.accounts).filter((a) => !a.archived || a.id === now.accountId)
  const isOut = now.direction === 'out'
  return (
    <div className="picked">
      <RadioField
        legend="Which way did the money go?"
        options={[{ value: 'out', label: 'Out: I paid for something' }, { value: 'in', label: 'In: I was paid, or got money back' }]}
        value={now.direction}
        onChange={(direction) => set({ direction })}
      />
      <TextField label={isOut ? 'Who did you pay?' : 'Who was it from?'} value={now.name} onChange={(name) => set({ name })} error={errors.name} />
      <div className="field-row">
        <TextField label="Amount" type="money" value={now.amount} onChange={(amount) => set({ amount })} error={errors.amount} />
        <TextField label="Date" type="date" value={now.date} onChange={(date) => set({ date })} error={errors.date} />
      </div>
      <SelectField label="Account" value={now.accountId} onChange={(accountId) => set({ accountId })} error={errors.accountId}>
        {!accounts.some((a) => a.id === now.accountId) && <option value={now.accountId}>Choose an account</option>}
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </SelectField>
      {isOut && placeOf(ledger, now).hasJobs && (
        <JobSelect label="Which job is it for?" value={now.parts[0]!.choice} onChange={(choice) => set({ parts: [{ choice, amount: '' }] })} error={errors.parts?.[0]} waiting={waitingJobs} />
      )}
    </div>
  )
}
