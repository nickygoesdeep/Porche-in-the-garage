import { addDays, addMonths, monthsBetween } from './dates.js'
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
 * a one-off is paid. `paidToward` is what has been paid toward that date so far. Payments fill due
 * dates in order, each settling one at most, and 90% of the amount counts as paid.
 * `settled` is worth saving before the amount changes: past payments are then never judged against
 * the new amount.
 */
export function billStatus(
  job: Job,
  l: Ledger,
): { nextDue: string | null; paidToward: Cents; settled: Job['settled'] } {
  const { target, dueDate, repeat } = job
  let settled = job.settled
  if (job.kind !== 'bill' || dueDate === null) return { nextDue: null, paidToward: 0, settled }

  const dueAt = (cycle: number): string => (repeat ? dueDateAfter(dueDate, repeat, cycle) : dueDate)
  let cycle = 0
  if (repeat && settled) while (dueAt(cycle) <= settled.through) cycle++
  if (!repeat && settled && dueDate <= settled.through) return { nextDue: null, paidToward: 0, settled }

  // Before anything is settled, a repeating bill counts payments from one cycle before its first due date.
  const countAfter = settled?.on ?? (repeat ? dueAt(-1) : '')
  let paidToward = 0
  for (const payment of paymentsFrom(l, job.id)) {
    if (payment.date <= countAfter) continue
    paidToward += payment.amount
    if (target === null || paidToward * 10 < target * 9) continue
    settled = { through: dueAt(cycle), on: payment.date }
    paidToward = 0
    if (!repeat) return { nextDue: null, paidToward, settled }
    cycle++
  }
  return { nextDue: dueAt(cycle), paidToward, settled }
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
