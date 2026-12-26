import { addDays, addMonths, daysBetween, monthsBetween } from './dates.js'
import { accountBalance, carriedDebt, jobAvailable } from './ledger.js'
import type { Cents, Job, Ledger, Repeat } from './types.js'

const DUE_SOON_DAYS = 14

/** The due date `cycles` after the first. Always worked out from the first, so a due day of 31 comes back. */
function dueDateAfter(first: string, repeat: Repeat, cycles: number): string {
  switch (repeat) {
    case 'weekly':
      return addDays(first, 7 * cycles)
    case 'biweekly':
      return addDays(first, 14 * cycles)
    case 'monthly':
      return addMonths(first, cycles)
    case 'quarterly':
      return addMonths(first, 3 * cycles)
    case 'yearly':
      return addMonths(first, 12 * cycles)
  }
}

/** What was paid from a job, as positive amounts in date order (largest first within a day). */
function paymentsFrom(l: Ledger, jobId: string): { date: string; amount: Cents }[] {
  return l.txns
    .filter((t) => t.counted)
    .flatMap((t) => t.splits.filter((s) => s.jobId === jobId && s.amount < 0).map((s) => ({ date: t.date, amount: -s.amount })))
    .toSorted((a, b) => (a.date === b.date ? b.amount - a.amount : a.date < b.date ? -1 : 1))
}

/**
 * Where a bill stands. `nextDue` is its first unpaid due date, which may have passed, or null once
 * a one-off is paid; `paidToward` is what that date has received; `lastSettled` is the one before it.
 *
 * Each payment belongs to the earliest unpaid due date up to the one nearest the payment, never a
 * later one. If those are all paid it changes nothing: it is the last part of a bill, or the bank
 * row for one already marked paid. A date is paid once it has received 90% of the amount, and one
 * payment settles at most one date.
 */
export function billStatus(
  job: Job,
  l: Ledger,
): { nextDue: string | null; paidToward: Cents; lastSettled: string | null } {
  const { target, dueDate, repeat, paidThrough } = job
  if (job.kind !== 'bill' || dueDate === null) return { nextDue: null, paidToward: 0, lastSettled: null }

  const settles = (paid: Cents): boolean => target !== null && paid * 10 >= target * 9
  const saysPaid = (due: string): boolean => paidThrough !== null && due <= paidThrough
  const payments = paymentsFrom(l, job.id)

  if (repeat === null) {
    const paidToward = payments.reduce((sum, p) => sum + p.amount, 0)
    if (saysPaid(dueDate) || (paidToward > 0 && settles(paidToward))) {
      return { nextDue: null, paidToward: 0, lastSettled: dueDate }
    }
    return { nextDue: dueDate, paidToward, lastSettled: null }
  }

  const dueAt = (cycle: number): string => dueDateAfter(dueDate, repeat, cycle)
  let cycle = 0 // the first unpaid due date; every one before it is settled
  while (saysPaid(dueAt(cycle))) cycle++
  let paidToward = 0
  for (const { date, amount } of payments) {
    // Nearer the due date before (or exactly between the two): everything up to there is paid already.
    if (daysBetween(dueAt(cycle - 1), date) <= daysBetween(date, dueAt(cycle))) continue
    paidToward += amount
    if (!settles(paidToward)) continue
    cycle++
    paidToward = 0
  }
  return { nextDue: dueAt(cycle), paidToward, lastSettled: cycle > 0 ? dueAt(cycle - 1) : null }
}

/** A bill's first unpaid due date; for goals and debts, the date they are meant to be done by. */
export function nextDue(job: Job, l: Ledger, today: string): string | null {
  if (job.kind === 'bill') return billStatus(job, l).nextDue
  return job.kind === 'spending' ? null : job.dueDate
}

/** Due within 14 days, or already overdue. */
export const isDueSoon = (due: string, today: string): boolean => due <= addDays(today, DUE_SOON_DAYS)

/** Money put into a job less money taken out, by assignment, in the month of `today`. */
function assignedThisMonth(l: Ledger, jobId: string, today: string): Cents {
  const month = today.slice(0, 7)
  return l.assignments
    .filter((a) => a.date.slice(0, 7) === month)
    .reduce((sum, a) => sum + (a.toJobId === jobId ? a.amount : 0) - (a.fromJobId === jobId ? a.amount : 0), 0)
}

/** What the job held when this month began. Negative if last month was overspent. */
function carriedIn(l: Ledger, jobId: string, today: string): Cents {
  const before = (entry: { date: string }) => entry.date.slice(0, 7) < today.slice(0, 7)
  return jobAvailable({ ...l, txns: l.txns.filter(before), assignments: l.assignments.filter(before) }, jobId)
}

/** What a debt job is paying off: a card's carried debt, or all that is owed on a loan. */
function outstanding(job: Job, l: Ledger): Cents {
  const account = l.accounts.find((a) => a.id === job.accountId)
  if (!account) return 0
  return account.kind === 'card' ? carriedDebt(l, account.id) : Math.max(0, 0 - accountBalance(l, account.id))
}

/** Whether a quarterly or yearly bill is far enough away to be saved for a month at a time. */
export const isSpread = (job: Job, due: string, today: string): boolean =>
  (job.repeat === 'quarterly' || job.repeat === 'yearly') && !isDueSoon(due, today)

/** An even share of what was left when the month began, less what was assigned since. */
function monthlyShare(needed: Cents, available: Cents, assigned: Cents, today: string, due: string): Cents {
  const months = Math.max(1, monthsBetween(today, due))
  const share = Math.ceil((needed - (available - assigned)) / months)
  return Math.max(0, Math.min(share - assigned, needed - available))
}

/** How much more a job needs now. Never negative. */
export function shortfall(job: Job, l: Ledger, today: string): Cents {
  const target = job.kind === 'debt' ? outstanding(job, l) : job.target
  if (job.archived || target === null) return 0

  const assigned = assignedThisMonth(l, job.id, today)
  if (job.kind === 'spending') return Math.max(0, target - (carriedIn(l, job.id, today) + assigned))

  const available = jobAvailable(l, job.id)
  if (job.kind === 'bill') {
    const { nextDue: due, paidToward } = billStatus(job, l)
    if (due === null) return 0
    const needed = target - paidToward
    if (isSpread(job, due, today)) return monthlyShare(needed, available, assigned, today, due)
    return Math.max(0, needed - Math.max(0, available))
  }
  if (job.dueDate === null) return Math.max(0, target - available)
  return monthlyShare(target, available, assigned, today, job.dueDate)
}
