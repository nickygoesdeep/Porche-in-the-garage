import { billStatus } from '../../../core/src/shortfall.js'
import type { Job, Ledger, Repeat } from '../../../core/src/types.js'
import type { NewJob } from '../../../data/jobs.js'
import type { JobPatch } from '../../../data/writes.js'
import { rateText, readRate } from './rate.js'
import { moneyText, readMoney } from './typedMoney.js'

/** What a job form holds. Everything but the name may be left blank. */
export interface JobFields {
  name: string
  kind: NewJob['kind']
  amount: string
  due: string
  repeat: Repeat | 'once'
  accountId: string | null
  /** Interest, for a debt. It is kept on the card or loan itself. */
  rate: string
}

export type JobErrors = Partial<Record<'name' | 'amount' | 'rate' | 'accountId', string>>

export const emptyJobFields = (over: Partial<JobFields> = {}): JobFields => ({
  name: '', kind: 'spending', amount: '', due: '', repeat: 'monthly', accountId: null, rate: '', ...over,
})

export const aprOf = (l: Ledger, accountId: string | null): number | null =>
  l.accounts.find((a) => a.id === accountId)?.apr ?? null

/** `apr` is there for a debt only. */
export function readJobFields(f: JobFields): { value: NewJob; apr?: number | null } | { errors: JobErrors } {
  const errors: JobErrors = {}
  const name = f.name.trim()
  if (name === '') errors.name = 'Give the job a name.'
  const isDebt = f.kind === 'debt'
  const amount = isDebt || f.amount.trim() === '' ? null : readMoney(f.amount)
  if (amount && 'problem' in amount) errors.amount = amount.problem
  const rate = readRate(isDebt ? f.rate : '')
  if ('problem' in rate) errors.rate = rate.problem
  if (Object.keys(errors).length > 0) return { errors }
  return {
    value: {
      name,
      kind: f.kind,
      target: amount && 'cents' in amount ? amount.cents : null,
      dueDate: f.kind === 'spending' || f.due === '' ? null : f.due,
      repeat: f.kind === 'bill' && f.repeat !== 'once' ? f.repeat : null,
      accountId: f.accountId,
    },
    ...(isDebt && 'apr' in rate && { apr: rate.apr }),
  }
}

/** The form filled in with a job as it is. A bill shows its next due date; the first one may be years ago. */
export const fieldsOfJob = (job: Job, l: Ledger): JobFields => ({
  name: job.name,
  kind: job.kind,
  amount: job.target === null ? '' : moneyText(job.target),
  due: (job.kind === 'bill' ? billStatus(job, l).nextDue : null) ?? job.dueDate ?? '',
  repeat: job.repeat ?? (job.kind === 'bill' ? 'once' : 'monthly'),
  accountId: job.accountId,
  rate: rateText(aprOf(l, job.accountId)),
})

/**
 * What differs between the form as it was filled in and as it is now. Only that is saved, so that a change
 * made on another device in the meantime isn't put back. A new repeat counts from the due date on screen.
 */
export function changesTo(start: JobFields, now: JobFields): { patch: JobPatch; apr?: number | null } | { errors: JobErrors } {
  const read = readJobFields(now)
  if ('errors' in read) return read
  const { name, target, dueDate, repeat } = read.value
  const patch: JobPatch = {}
  if (now.name !== start.name) patch.name = name
  if (now.amount !== start.amount) patch.target = target
  if (now.repeat !== start.repeat) patch.repeat = repeat
  if (now.due !== start.due || patch.repeat !== undefined) patch.dueDate = dueDate
  return { patch, ...(now.rate !== start.rate && read.apr !== undefined && { apr: read.apr }) }
}
