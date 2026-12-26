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
 * A bill's first unpaid due date, which may have passed, or null once a one-off is paid.
 * Payments fill due dates in order, and 90% of the amount counts as paid.
 * For goals and debts, the date they are meant to be done by.
 */
export function nextDue(job: Job, l: Ledger, today: string): string | null {
  const { kind, target, dueDate, repeat } = job
  if (kind === 'spending' || dueDate === null) return null
  if (kind !== 'bill' || target === null) return dueDate

  const cycleStart = repeat && dueDateAfter(dueDate, repeat, -1)
  let settled = 0
  let paid = 0
  for (const payment of paymentsFrom(l, job.id)) {
    if (cycleStart !== null && payment.date <= cycleStart) continue
    paid += payment.amount
    if (paid * 10 < target * 9) continue
    if (repeat === null) return null
    settled++
    paid = 0
  }
  return repeat === null ? dueDate : dueDateAfter(dueDate, repeat, settled)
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

/** How much more a job needs now. Never negative. */
export function shortfall(job: Job, l: Ledger, today: string): Cents {
  const needed = job.kind === 'debt' ? outstanding(job, l) : job.target
  if (job.archived || needed === null) return 0

  const assigned = assignedThisMonth(l, job.id, today)
  if (job.kind === 'spending') return Math.max(0, needed - (carriedIn(l, job.id, today) + assigned))

  const available = jobAvailable(l, job.id)
  const due = nextDue(job, l, today)
  if (job.kind === 'bill') {
    if (due === null) return 0
    const spread = (job.repeat === 'quarterly' || job.repeat === 'yearly') && !isDueSoon(due, today)
    if (!spread) return Math.max(0, needed - Math.max(0, available))
  }
  if (due === null) return Math.max(0, needed - available)

  // An even share of what was left when the month began, less what was assigned since.
  const months = Math.max(1, monthsBetween(today, due))
  const share = Math.ceil((needed - (available - assigned)) / months)
  return Math.max(0, Math.min(share - assigned, needed - available))
}
