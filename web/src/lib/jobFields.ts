import type { Repeat } from '../../../core/src/types.js'
import type { NewJob } from '../../../data/jobs.js'
import { readMoney } from './typedMoney.js'

/** What a job form holds. Everything but the name may be left blank. */
export interface JobFields {
  name: string
  kind: NewJob['kind']
  amount: string
  due: string
  repeat: Repeat
  accountId: string | null
}

export type JobErrors = Partial<Record<'name' | 'amount', string>>

export const emptyJobFields = (over: Partial<JobFields> = {}): JobFields => ({
  name: '', kind: 'spending', amount: '', due: '', repeat: 'monthly', accountId: null, ...over,
})

export function readJobFields(f: JobFields): { value: NewJob } | { errors: JobErrors } {
  const errors: JobErrors = {}
  const name = f.name.trim()
  if (name === '') errors.name = 'Give the job a name.'
  const amount = f.kind === 'debt' || f.amount.trim() === '' ? null : readMoney(f.amount)
  if (amount && 'problem' in amount) errors.amount = amount.problem
  if (Object.keys(errors).length > 0) return { errors }
  return {
    value: {
      name,
      kind: f.kind,
      target: amount && 'cents' in amount ? amount.cents : null,
      dueDate: f.kind === 'spending' || f.due === '' ? null : f.due,
      repeat: f.kind === 'bill' ? f.repeat : null,
      accountId: f.accountId,
    },
  }
}
