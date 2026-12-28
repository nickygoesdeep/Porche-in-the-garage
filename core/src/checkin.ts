import { needsCheck } from './activity.js'
import { addDays, dayOfWeek, daysBetween } from './dates.js'
import { ledgersByJob, overspentJobs, SPENDABLE_KINDS, summary } from './ledger.js'
import { isReadyForReview, MIN_DAYS_APART, type Neighbours, type Promise_ } from './promises.js'
import { isDueSoon, nextDue, shortfall } from './shortfall.js'
import { suggest } from './suggest.js'
import type { Cents, Job, Ledger } from './types.js'

/**
 * `finishedOn` is the user's own date when they finished it. `step` is where they left one that isn't finished, and
 * `said` is what they answered about last week's promise in it, so that both are there on any device.
 */
export interface Checkin {
  id: string
  dueDate: string
  startedAt: string | null
  finishedAt: string | null
  finishedOn: string | null
  unassignedAtFinish: Cents | null
  step: StepName | null
  said: 'kept' | 'missed' | null
}

export type StepName = 'catch_up' | 'confirm' | 'cover' | 'assign' | 'review_promise' | 'make_promise'

export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6
interface Due {
  dueDate: string
  isOpen: boolean
}

/**
 * The check-in to do now, or the next one. `checkinDay` 0 is Sunday. Only the latest due date can
 * be open, so missed weeks don't stack up. One finished early is recorded under the date it was for.
 * A finished check-in covers every due date up to the day it was finished, and any less than
 * MIN_DAYS_APART after the one it was for, so changing the day doesn't reopen it.
 */
export function currentDue(
  checkinDay: Weekday,
  finished: Checkin[],
  today: string,
): Due {
  const isCovered = (due: string): boolean => coveredBy(due, finished) !== null
  const latest = addDays(today, -((dayOfWeek(today) - checkinDay + 7) % 7))
  if (!isCovered(latest)) return { dueDate: latest, isOpen: true }
  let next = addDays(latest, 7)
  while (isCovered(next)) next = addDays(next, 7)
  return { dueDate: next, isOpen: false }
}

/** Whether the check-in for that date was begun and left part way. */
export const isUnderway = (due: string, checkins: Checkin[]): boolean =>
  checkins.some((c) => c.dueDate === due && c.finishedAt === null && c.step !== null)

/** The finished check-in that already covers this due date, or null. The database refuses to finish a covered one. */
export const coveredBy = (due: string, checkins: Checkin[]): Checkin | null =>
  checkins.find(
    (c) => c.finishedAt !== null && (daysBetween(c.dueDate, due) < MIN_DAYS_APART || (c.finishedOn !== null && due <= c.finishedOn)),
  ) ?? null

/** The check-in that settled a promise, or null while it is open: the first it was old enough for. */
export function reviewedIn(p: Promise_, checkins: Checkin[]): Checkin | null {
  if (p.result === 'open') return null
  const fits = checkins.filter((c) => c.finishedOn !== null && isReadyForReview(p, c.finishedOn))
  return fits.toSorted((a, b) => (a.finishedOn! < b.finishedOn! ? -1 : 1))[0] ?? null
}

/** The promises made just before and just after this one, the earlier with the check-in that settled it. */
export function neighboursOf(p: Promise_, promises: Promise_[], checkins: Checkin[]): Neighbours {
  const byAge = promises.toSorted((a, b) => Date.parse(a.madeAt) - Date.parse(b.madeAt))
  const last = byAge.findLast((o) => Date.parse(o.madeAt) < Date.parse(p.madeAt))
  const review = last && reviewedIn(last, checkins)
  return {
    before: last && review?.finishedOn && review.finishedAt ? { promise: last, review: { on: review.finishedOn, at: review.finishedAt } } : null,
    next: byAge.find((o) => Date.parse(o.madeAt) > Date.parse(p.madeAt)) ?? null,
  }
}

/** Whether the next check-in can be done before its day. Within a week, so that doing it again never skips weeks. */
export const canStartEarly = ({ dueDate, isOpen }: Due, today: string): boolean => !isOpen && daysBetween(today, dueDate) < 7

/** The day an open promise will be looked at: today if that can be done now, or the first check-in it is old enough for. */
export function reviewDateOf(p: Promise_, checkinDay: Weekday, finished: Checkin[], today: string): string {
  const { dueDate, isOpen } = currentDue(checkinDay, finished, today)
  if (isOpen && isReadyForReview(p, today)) return today
  let date = isOpen ? addDays(dueDate, 7) : dueDate
  while (!isReadyForReview(p, date)) date = addDays(date, 7)
  return date
}

/** The accounts whose balance is compared with the bank's. */
export const toConfirm = (l: Ledger) => l.accounts.filter((a) => !a.archived && SPENDABLE_KINDS.includes(a.kind))

/** Bills due soon, or late, that don't hold enough yet, the earliest first. */
export function shortBills(l: Ledger, today: string): { job: Job; due: string; short: Cents }[] {
  const own = ledgersByJob(l)
  return l.jobs
    .filter((j) => j.kind === 'bill')
    .flatMap((job) => {
      const due = nextDue(job, own.get(job.id)!, today)
      const short = shortfall(job, own.get(job.id)!, today)
      return due !== null && short > 0 && isDueSoon(due, today) ? [{ job, due, short }] : []
    })
    .toSorted((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0))
}

/**
 * The steps of this check-in, in order, each with how many things it has to do. A promise too young
 * to review carries over to the next check-in, so it is neither reviewed nor replaced. `toCheck` is everything there
 * is to look at, for a caller that also knows of possible transfers and bills.
 */
export function steps(
  l: Ledger,
  open: Promise_ | null,
  today: string,
  toCheck = l.txns.filter((t) => needsCheck(l, t)).length,
): { name: StepName; count: number }[] {
  // Covering an overspent job is the only suggestion that gives a job money without using free money.
  const toAssign = suggest(l, today).filter((s) => s.toJobId === null || s.freeUsed > 0).length
  const isOpen = open?.result === 'open'
  const carriesOver = isOpen && !isReadyForReview(open, today)
  const all: { name: StepName; count: number }[] = [
    { name: 'catch_up', count: toConfirm(l).length },
    { name: 'confirm', count: toCheck },
    { name: 'cover', count: overspentJobs(l).length },
    // Money that no suggestion would use is still shown, and so is a bill that no free money is left for.
    { name: 'assign', count: Math.max(summary(l).noJobYet === 0 ? 0 : 1, toAssign, shortBills(l, today).length) },
    { name: 'review_promise', count: isOpen && !carriesOver ? 1 : 0 },
    { name: 'make_promise', count: carriesOver ? 0 : 1 },
  ]
  return all.filter(({ name, count }) => count > 0 || name === 'catch_up')
}

export const STEP_ORDER: readonly StepName[] = ['catch_up', 'confirm', 'cover', 'assign', 'review_promise', 'make_promise']

/** Where to be, of the steps there are: where they left it, or if that has nothing left to do, the next that has. */
export function placeIn(left: StepName | null, names: StepName[]): StepName {
  if (left === null) return names[0]!
  const from = STEP_ORDER.indexOf(left)
  return names.find((n) => STEP_ORDER.indexOf(n) >= from) ?? names.at(-1)!
}
