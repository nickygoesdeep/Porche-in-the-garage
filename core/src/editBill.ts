import { addDays } from './dates.js'
import { billHistory, billStatus, lastPaymentDate } from './shortfall.js'
import type { Job, Ledger } from './types.js'

export type BillEdit = Partial<Pick<Job, 'target' | 'dueDate' | 'repeat'>>

const later = (a: string | null, b: string | null): string | null => ((a ?? '') > (b ?? '') ? a : b)
const notAfter = (date: string | null, today: string): string | null => (date !== null && date > today ? today : date)

/**
 * What to store when a bill's amount or schedule is changed: empty if nothing would, and with a `dueDate`
 * only if the schedule does. `dueDate` in the edit is the next due date, not the first one ever.
 *
 * Past due dates are judged by the amount and schedule, so what is settled is saved first, and the payments
 * that settled it are used up. After a new schedule its due date is always unpaid: that is what the person
 * left on screen. `paymentsAfter` only moves forward, since using up more can't make a date look paid. It is
 * never later than today: a payment dated years ahead by mistake would otherwise block every real one until
 * then. Until its date is put right, that payment can still count toward the new due date.
 */
export function editBill(job: Job, l: Ledger, edit: BillEdit, today: string): Partial<Job> {
  const { nextDue, lastSettled, usedUp } = billHistory(job, l)
  const shown = nextDue ?? job.dueDate
  const { target = job.target, dueDate = shown, repeat = job.repeat } = edit
  const reschedules = dueDate !== shown || repeat !== job.repeat
  if (!reschedules && target === job.target) return {}

  const settled = {
    ...(target !== job.target && { target }),
    paidThrough: later(job.paidThrough, lastSettled),
    paymentsAfter: later(job.paymentsAfter, notAfter(usedUp, today)),
  }
  if (!reschedules) return settled
  const changed = { ...settled, dueDate, repeat }
  if (dueDate === null) return changed
  if (changed.paidThrough !== null && changed.paidThrough >= dueDate) changed.paidThrough = addDays(dueDate, -1)
  // A part-payment can cover a smaller amount set in the same edit. Then it is used up as well.
  const isUnpaid = billStatus({ ...job, ...changed }, l).nextDue === dueDate
  return isUnpaid ? changed : { ...changed, paymentsAfter: later(changed.paymentsAfter, notAfter(lastPaymentDate(l, job.id), today)) }
}
