import { addDays, dayOfWeek, daysBetween } from './dates.js'
import { jobAvailable, summary } from './ledger.js'
import { isReadyForReview, MIN_DAYS_APART, type Promise_ } from './promises.js'
import { suggest } from './suggest.js'
import type { AccountKind, Cents, Ledger } from './types.js'

/** `finishedOn` is the user's own date when they finished it. */
export interface Checkin {
  id: string
  dueDate: string
  startedAt: string | null
  finishedAt: string | null
  finishedOn: string | null
  unassignedAtFinish: Cents | null
}

export type StepName = 'catch_up' | 'confirm' | 'cover' | 'assign' | 'review_promise' | 'make_promise'

const SPENDABLE_KINDS: readonly AccountKind[] = ['checking', 'savings', 'cash', 'card']

/**
 * The check-in to do now, or the next one. `checkinDay` 0 is Sunday. Only the latest due date can
 * be open, so missed weeks don't stack up. One finished early is recorded under the date it was for.
 * A finished check-in covers every due date up to the day it was finished, and any less than
 * MIN_DAYS_APART after the one it was for, so changing the day doesn't reopen it.
 */
export function currentDue(
  checkinDay: 0 | 1 | 2 | 3 | 4 | 5 | 6,
  finished: Checkin[],
  today: string,
): { dueDate: string; isOpen: boolean } {
  const isCovered = (due: string): boolean =>
    finished.some(
      (c) =>
        c.finishedAt !== null &&
        (daysBetween(c.dueDate, due) < MIN_DAYS_APART || (c.finishedOn !== null && due <= c.finishedOn)),
    )
  const latest = addDays(today, -((dayOfWeek(today) - checkinDay + 7) % 7))
  if (!isCovered(latest)) return { dueDate: latest, isOpen: true }
  let next = addDays(latest, 7)
  while (isCovered(next)) next = addDays(next, 7)
  return { dueDate: next, isOpen: false }
}

/**
 * The steps of this check-in, in order, each with how many things it has to do. A promise too young
 * to review carries over to the next check-in, so it is neither reviewed nor replaced.
 */
export function steps(l: Ledger, open: Promise_ | null, today: string): { name: StepName; count: number }[] {
  // Covering an overspent job is the only suggestion that gives a job money without using free money.
  const toAssign = suggest(l, today).filter((s) => s.toJobId === null || s.freeUsed > 0).length
  const isOpen = open?.result === 'open'
  const carriesOver = isOpen && !isReadyForReview(open, today)
  const all: { name: StepName; count: number }[] = [
    { name: 'catch_up', count: l.accounts.filter((a) => !a.archived && SPENDABLE_KINDS.includes(a.kind)).length },
    { name: 'confirm', count: l.txns.filter((t) => t.counted && !t.confirmed && t.transferId === null).length },
    { name: 'cover', count: l.jobs.filter((j) => jobAvailable(l, j.id) < 0).length },
    // Money that no suggestion would use is still shown.
    { name: 'assign', count: summary(l).noJobYet === 0 ? 0 : Math.max(1, toAssign) },
    { name: 'review_promise', count: isOpen && !carriesOver ? 1 : 0 },
    { name: 'make_promise', count: carriesOver ? 0 : 1 },
  ]
  return all.filter(({ name, count }) => count > 0 || name === 'catch_up')
}
