import { editBill } from './editBill.js'
import type { Job, Ledger } from './types.js'

export type JobPatch = Partial<Pick<Job, 'name' | 'target' | 'dueDate' | 'repeat' | 'archived'>>

/** What to store when a job is changed. For a bill, `dueDate` is its next due date; `editBill` says what else has to change with it. */
export function changeJob(job: Job, l: Ledger, patch: JobPatch, today: string): Partial<Job> {
  if (job.kind !== 'bill') return patch
  const { target, dueDate, repeat, ...rest } = patch
  return { ...rest, ...editBill(job, l, { target, dueDate, repeat }, today) }
}

/** A change as the database takes it. */
export const toJobRow = ({ dueDate, paidThrough, paymentsAfter, ...rest }: Partial<Job>) => ({
  ...rest,
  ...(dueDate !== undefined && { due_date: dueDate }),
  ...(paidThrough !== undefined && { paid_through: paidThrough }),
  ...(paymentsAfter !== undefined && { payments_after: paymentsAfter }),
})
