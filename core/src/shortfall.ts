import { addDays, addMonths, daysBetween, firstOfNextMonth, monthsBetween } from './dates.js'
import { accountBalance, carriedDebt, jobAvailable } from './ledger.js'
import type { Account, Cents, Job, Ledger, Repeat } from './types.js'

const DUE_SOON_DAYS = 14

/** The due date `cycles` after the first. Always worked out from the first, so a due day of 31 comes back. */
export function dueDateAfter(first: string, repeat: Repeat, cycles: number): string {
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

interface Payment {
  date: string
  amount: Cents
}

/**
 * What was paid from a job, as positive amounts in date order (largest first within a day).
 * Money coming back that exactly equals an earlier payment is that payment returned: the latest
 * such payment is left out.
 */
function paymentsFrom(l: Ledger, jobId: string): Payment[] {
  const rows = l.txns
    .filter((t) => t.counted)
    .flatMap((t) => t.splits.filter((s) => s.jobId === jobId).map((s) => ({ date: t.date, amount: -s.amount })))
    .toSorted((a, b) => (a.date === b.date ? b.amount - a.amount : a.date < b.date ? -1 : 1))
  const payments: Payment[] = []
  for (const row of rows) {
    if (row.amount > 0) payments.push(row)
    const returned = row.amount < 0 ? payments.findLastIndex((p) => p.amount === -row.amount) : -1
    if (returned >= 0) payments.splice(returned, 1)
  }
  return payments
}

export const lastPaymentDate = (l: Ledger, jobId: string): string | null => paymentsFrom(l, jobId).at(-1)?.date ?? null

interface BillStatus {
  nextDue: string | null
  paidToward: Cents
  lastSettled: string | null
}

/**
 * Where a bill stands. `nextDue` is its first unpaid due date, which may have passed, or null once
 * a one-off is paid; `paidToward` is what that date has received; `lastSettled` is the one before it.
 *
 * Each payment belongs to the earliest unpaid due date up to the one nearest the payment, never a
 * later one. If those are all paid it changes nothing: it is the last part of a bill, or the bank
 * row for one already marked paid. A date is paid once it has received 90% of the amount, or 75%
 * when the next payment is clearly for the following date. A payment is never divided between dates.
 * Payments used up by an edit (`paymentsAfter`) are left out, after returned ones, so the return of one
 * that is used up changes nothing.
 */
export function billStatus(job: Job, l: Ledger): BillStatus {
  const { nextDue, paidToward, lastSettled } = billHistory(job, l)
  return { nextDue, paidToward, lastSettled }
}

/** `billStatus`, and in `usedUp` the date of the last payment that doesn't count toward `nextDue`. */
export function billHistory(job: Job, l: Ledger): BillStatus & { usedUp: string | null } {
  const { target, dueDate, repeat, paidThrough, paymentsAfter } = job
  if (job.kind !== 'bill') return { nextDue: null, paidToward: 0, lastSettled: null, usedUp: null }
  const payments = paymentsFrom(l, job.id).filter((p) => paymentsAfter === null || p.date > paymentsAfter)
  const lastPaid = payments.at(-1)?.date ?? null
  if (dueDate === null) return { nextDue: null, paidToward: 0, lastSettled: null, usedUp: lastPaid }

  const settles = (paid: Cents): boolean => target !== null && paid * 10 >= target * 9
  const saysPaid = (due: string): boolean => paidThrough !== null && due <= paidThrough

  if (repeat === null) {
    const paidToward = payments.reduce((sum, p) => sum + p.amount, 0)
    if (saysPaid(dueDate) || (paidToward > 0 && settles(paidToward))) {
      return { nextDue: null, paidToward: 0, lastSettled: dueDate, usedUp: lastPaid }
    }
    return { nextDue: dueDate, paidToward, lastSettled: null, usedUp: null }
  }

  const dueAt = (cycle: number): string => dueDateAfter(dueDate, repeat, cycle)
  let cycle = 0 // the first unpaid due date; every one before it is settled
  while (saysPaid(dueAt(cycle))) cycle++
  let paidToward = 0
  let usedUp: string | null = null
  let previous: string | null = null // the last payment counted
  // Whether the due date nearest to `date` is this one or later. Exactly between two, the earlier is nearest.
  const reaches = (date: string, due: number): boolean =>
    daysBetween(dueAt(due - 1), date) > daysBetween(date, dueAt(due))
  // At least three quarters paid, and the payment is over 1.5 times what is missing: that bill was just low.
  const wasLow = (amount: Cents): boolean =>
    target !== null && paidToward * 4 >= target * 3 && amount * 2 > (target - paidToward) * 3
  for (const { date, amount } of payments) {
    if (!reaches(date, cycle)) {
      usedUp = date
      continue
    }
    // One step is enough: the next date has received nothing yet, so it can't be a low bill too.
    if (reaches(date, cycle + 1) && wasLow(amount)) {
      cycle++
      paidToward = 0
      usedUp = previous
    }
    paidToward += amount
    previous = date
    if (!settles(paidToward)) continue
    cycle++
    usedUp = date
    paidToward = 0
  }
  return { nextDue: dueAt(cycle), paidToward, lastSettled: cycle > 0 ? dueAt(cycle - 1) : null, usedUp }
}

/** The due date after a repeating bill's next one, once that is paid. Null when there isn't one. */
export function dueAfterNext(job: Job, l: Ledger): string | null {
  const { nextDue: due } = billStatus(job, l)
  return due === null || job.repeat === null ? null : billStatus({ ...job, paidThrough: due }, l).nextDue
}

/** A bill's first unpaid due date; for goals and debts, the date they are meant to be done by. */
export function nextDue(job: Job, l: Ledger, today: string): string | null {
  if (job.kind === 'bill') return billStatus(job, l).nextDue
  return job.kind === 'spending' ? null : job.dueDate
}

/** At most 14 days away, or already passed. */
export const isDueSoon = (due: string, today: string): boolean => due <= addDays(today, DUE_SOON_DAYS)

/**
 * Money put into a job less money taken out, by assignment, since the month of `today` began. A move can be dated in the
 * next month only when today has gone back over the 1st with a change of timezone, and what it gave is there all the same.
 */
function assignedThisMonth(l: Ledger, jobId: string, today: string): Cents {
  const month = today.slice(0, 7)
  return l.assignments
    .filter((a) => a.date.slice(0, 7) >= month)
    .reduce((sum, a) => sum + (a.toJobId === jobId ? a.amount : 0) - (a.fromJobId === jobId ? a.amount : 0), 0)
}

/** What the job held when this month began. Negative if last month was overspent. */
function carriedIn(l: Ledger, jobId: string, today: string): Cents {
  const before = (entry: { date: string }) => entry.date.slice(0, 7) < today.slice(0, 7)
  return jobAvailable({ ...l, txns: l.txns.filter(before), assignments: l.assignments.filter(before) }, jobId)
}

/** What a debt job is paying off: a card's carried debt, or all that is owed on a loan. */
export function outstanding(job: Pick<Job, 'accountId'>, l: Ledger): Cents {
  const account = l.accounts.find((a) => a.id === job.accountId)
  if (!account) return 0
  return account.kind === 'card' ? carriedDebt(l, account.id) : Math.max(0, 0 - accountBalance(l, account.id))
}

/** Cards and loans being paid off over time that no job is for. A job pays off one, and each has at most one. */
export const debtsWithoutJob = (l: Ledger): Account[] =>
  l.accounts.filter(
    (a) => !a.archived && (a.kind === 'card' || a.kind === 'loan') && outstanding({ accountId: a.id }, l) > 0 && !l.jobs.some((j) => j.accountId === a.id),
  )

/** Whether a quarterly or yearly bill is far enough away to be saved for a month at a time. */
export const isSpread = (job: Job, due: string, today: string): boolean =>
  (job.repeat === 'quarterly' || job.repeat === 'yearly') && !isDueSoon(due, today)

/** An even share of what was left when the month began, less what was assigned since. */
function monthlyShare(needed: Cents, saved: Cents, assigned: Cents, today: string, due: string): Cents {
  const months = Math.max(1, monthsBetween(today, due))
  const share = Math.ceil((needed - (saved - assigned)) / months)
  return Math.max(0, Math.min(share - assigned, needed - saved))
}

/** What was spent from a job, less refunds. Zero when more came in than went out. */
export const spentFrom = (l: Ledger, jobId: string): Cents => Math.max(0, 0 - jobAvailable({ ...l, assignments: [] }, jobId))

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
  // Buying what a goal was for is progress, not a reason to save for it again.
  const progress = job.kind === 'goal' ? available + spentFrom(l, job.id) : available
  return monthlyShare(target, progress, assigned, today, job.dueDate)
}

/** Whether next month is close enough to start setting money aside for it. */
export const isNextMonthSoon = (today: string): boolean => isDueSoon(firstOfNextMonth(today), today)

/** What a spending job lacks for next month, once that is at most 14 days away. Never negative. */
export function nextMonthShortfall(job: Job, l: Ledger, today: string): Cents {
  if (job.kind !== 'spending' || job.archived || job.target === null) return 0
  if (!isNextMonthSoon(today)) return 0
  return Math.max(0, job.target - Math.max(0, jobAvailable(l, job.id)))
}
