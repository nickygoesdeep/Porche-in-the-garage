import type { Repeat } from '../../../core/src/types.js'
import type { JobErrors, JobFields } from '../lib/jobFields.js'
import { SelectField, TextField } from './fields.js'

export const REPEATS: Record<Repeat | 'once', string> = {
  weekly: 'Every week',
  biweekly: 'Every two weeks',
  monthly: 'Every month',
  quarterly: 'Every three months',
  yearly: 'Every year',
  once: 'Just once',
}
const AMOUNT_LABELS = { bill: 'How much is it?', spending: 'How much a month?', goal: 'How much do you want to save?' }

interface Props {
  fields: JobFields
  errors: JobErrors
  onChange: (part: Partial<JobFields>) => void
}

/** The amount and dates a job of this kind can have. All of them can wait. */
export function JobFormFields({ fields, errors, onChange }: Props) {
  const { kind } = fields
  return (
    <>
      {kind !== 'debt' && (
        <TextField
          label={AMOUNT_LABELS[kind]}
          type="money"
          value={fields.amount}
          onChange={(amount) => onChange({ amount })}
          hint="Leave it blank if you're not sure."
          error={errors.amount}
        />
      )}
      {kind !== 'spending' && (
        <div className="field-row">
          <TextField
            label={kind === 'bill' ? 'Next due' : 'By when, if there is a date'}
            type="date"
            value={fields.due}
            onChange={(due) => onChange({ due })}
          />
          {kind === 'bill' && (
            <SelectField label="How often" value={fields.repeat} onChange={(repeat) => onChange({ repeat: repeat as JobFields['repeat'] })}>
              {Object.entries(REPEATS).map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </SelectField>
          )}
        </div>
      )}
      {kind === 'debt' && fields.accountId !== null && (
        <TextField
          label="Interest rate"
          type="percent"
          value={fields.rate}
          onChange={(rate) => onChange({ rate })}
          hint="The yearly rate (APR) on your statement. Suggestions put the highest one first. Leave it blank if you're not sure."
          error={errors.rate}
        />
      )}
    </>
  )
}
