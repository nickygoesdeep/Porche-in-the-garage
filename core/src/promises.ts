import { addDays, daysBetween } from './dates.js'
import { accountBalance, carriedDebt } from './ledger.js'
import { formatCents } from './money.js'
import type { Account, Assignment, Cents, Ledger, Txn } from './types.js'

/**
 * `targetId` is a card or loan account for `pay_debt`, a job for `save` and `limit`. `amount` is positive.
 * `payTold` is `payNeeded` at the moment a `pay_debt` promise was made, kept as it was; null for other kinds.
 * `decidedBy` says whose answer `result` is; `actual` is always the app's own number.
 */
export interface Promise_ {
  id: string
  kind: 'pay_debt' | 'save' | 'limit' | 'own_words'
  targetId: string | null
  amount: Cents | null
  text: string
  madeOn: string
  madeAt: string
  payTold: Cents | null
  result: 'open' | 'kept' | 'missed'
  actual: Cents | null
  decidedBy: 'app' | 'user' | null
}

const total = (amounts: Cents[]): Cents => amounts.reduce((sum, amount) => sum + amount, 0)
const earlier = (a: string, b: string): string => (a < b ? a : b)

/** The fewest days from one check-in's due date to the next, and from a promise to its review. */
export const MIN_DAYS_APART = 4

/** Whether a promise is old enough to judge. A younger one carries over to the next check-in. */
export const isReadyForReview = (p: Promise_, today: string): boolean => daysBetween(p.madeOn, today) >= MIN_DAYS_APART

/** The last days that can ever count toward a limit and toward a debt. Money set aside has no such day. */
const lastLimitDay = (p: Promise_): string => addDays(p.madeOn, 6)
const lastDebtDay = (p: Promise_): string => addDays(p.madeOn, 7)

/** The week a promise covers: 7 days from the day it was made, or up to the day before the review if sooner. */
export function promiseWindow(p: Promise_, reviewDate: string): { from: string; to: string } {
  const to = earlier(lastLimitDay(p), addDays(reviewDate, -1))
  return { from: p.madeOn, to: to < p.madeOn ? p.madeOn : to }
}

/** The last day whose payments count toward a debt. Unlike a limit, the review day counts. */
const lastPayDay = (p: Promise_, reviewDate: string): string => earlier(reviewDate, lastDebtDay(p))

/** The days a promise is judged on, for showing. */
export function judgedPeriod(p: Promise_, reviewDate: string): { from: string; to: string } {
  if (p.kind === 'limit') return promiseWindow(p, reviewDate)
  return { from: p.madeOn, to: p.kind === 'pay_debt' ? lastPayDay(p, reviewDate) : reviewDate }
}

/** The most days that today can differ by between two timezones. A date further ahead was put right since it was entered. */
const MOST_DAYS_MOVED = 2

/**
 * When a promise is judged: the day, and the moment the check-in that settled it finished, or null for now. Choosing
 * another timezone can move today back, so something entered by that moment can be dated after that day. It was done
 * all the same, and counts. What was entered later and is dated after it doesn't.
 */
interface Review {
  on: string
  at: string | null
}
const isAheadOf = (review: Review, row: { date: string; createdAt: string }): boolean =>
  row.date > review.on && row.date <= addDays(review.on, MOST_DAYS_MOVED) && (review.at === null || Date.parse(row.createdAt) <= Date.parse(review.at))

/** A promise that a check-in has settled: the day of that check-in, and the moment it finished. */
export interface Settled {
  promise: Promise_
  review: { on: string; at: string }
}

/** The promises made just before and just after one, whatever they are about. */
export interface Neighbours {
  before: Settled | null
  next: Promise_ | null
}

/** Whether a transaction came after the promise, going by when it was entered on the day itself. */
const isSince = (p: Promise_, t: Txn): boolean =>
  t.date > p.madeOn || (t.date === p.madeOn && Date.parse(t.createdAt) >= Date.parse(p.madeAt))

/** Whether a transaction is on the days a limit or a debt promise is judged on. One dated ahead of the review can be, up to the promise's own last day. */
function isOnItsDays(p: Promise_, t: Txn, review: Review): boolean {
  const last = p.kind === 'limit' ? lastLimitDay(p) : lastDebtDay(p)
  return isSince(p, t) && (t.date <= judgedPeriod(p, review.on).to || (t.date <= last && isAheadOf(review, t)))
}

/** Whether two promises are about the same thing, so that a transaction counts toward only one of them. */
const isSameAim = (p: Promise_, other: Promise_): boolean => other.kind === p.kind && other.targetId === p.targetId

/**
 * Which of two promises about the same thing has a transaction, for both of them: the later one, if it came after that
 * was made, unless the earlier one was settled with it already counted.
 */
const isForLater = (t: Txn, { promise, review }: { promise: Promise_; review: Review }, later: Promise_): boolean =>
  isSince(later, t) && !(review.at !== null && Date.parse(t.createdAt) <= Date.parse(review.at) && isOnItsDays(promise, t, review))

/** The counted transactions that a limit or a debt promise is judged by, before looking at what each was for. */
const txnsFor = (p: Promise_, l: Ledger, review: Review, { before, next }: Neighbours): Txn[] =>
  l.txns.filter(
    (t) =>
      t.counted &&
      isOnItsDays(p, t, review) &&
      !(before && isSameAim(p, before.promise) && !isForLater(t, before, p)) &&
      !(next && isSameAim(p, next) && isForLater(t, { promise: p, review }, next)),
  )

/** Net of refunds, but never below zero. */
function spent(p: Promise_, l: Ledger, review: Review, around: Neighbours): Cents {
  const splits = txnsFor(p, l, review, around).flatMap((t) => t.splits)
  return Math.max(0, 0 - total(splits.filter((s) => s.jobId === p.targetId).map((s) => s.amount)))
}

/** Whether the other side of a transfer is a card or loan: then the debt has moved, not gone. */
const isFromDebt = (t: Txn, l: Ledger): boolean =>
  l.txns.some(
    (other) =>
      other.transferId === t.transferId &&
      other.id !== t.id &&
      l.accounts.some((a) => a.id === other.accountId && (a.kind === 'card' || a.kind === 'loan')),
  )

/** The payments into a card or loan that can count toward a promise. Refunds and money from another card or loan can't. */
const paymentsTo = (account: Account, p: Promise_, l: Ledger, review: Review, around: Neighbours): Txn[] =>
  txnsFor(p, l, review, around).filter((t) => t.accountId === account.id && t.transferId !== null && t.amount > 0 && !isFromDebt(t, l))

/** What the payments took off a card's carried debt, or all of them for a loan. */
const paidOff = (account: Account, payments: Txn[]): Cents =>
  total(payments.map((t) => (account.kind === 'card' ? Math.max(0, t.debtPortion) : t.amount)))

/** Whether there is no more to pay off: no carried debt on a card, or nothing owed on a loan. */
const isPaidOff = (account: Account, l: Ledger): boolean =>
  account.kind === 'card' ? carriedDebt(l, account.id) === 0 : accountBalance(l, account.id) >= 0

/** Whether debt was moved to another card or loan since the day of the promise: it is still owed there. */
const movedDebtAway = (account: Account, p: Promise_, l: Ledger): boolean =>
  l.txns.some(
    (t) =>
      t.counted &&
      t.accountId === account.id &&
      t.transferId !== null &&
      (account.kind === 'card' ? t.debtPortion : t.amount) > 0 &&
      t.date >= p.madeOn &&
      isFromDebt(t, l),
  )

/** Money assigned to the job less money moved out of it, from the moment of the promise. */
const saved = (p: Promise_, l: Ledger, review: Review): Cents =>
  putIn(p, l.assignments.filter((a) => Date.parse(a.createdAt) > Date.parse(p.madeAt) && (a.date <= review.on || isAheadOf(review, a))))

/** What these moves put into the promise's job, less what they took out. */
function putIn(p: Promise_, moves: Assignment[]): Cents {
  const sum = (key: 'toJobId' | 'fromJobId') => total(moves.filter((a) => a[key] === p.targetId).map((a) => a.amount))
  return sum('toJobId') - sum('fromJobId')
}

const accountOf = (p: Pick<Promise_, 'targetId'>, l: Ledger): Account | undefined => l.accounts.find((a) => a.id === p.targetId)

/** Why it was kept: the amount itself, the debt being gone, or paying all that the app said to. */
type Because = 'amount' | 'cleared' | 'paid_as_told'

/**
 * The number a promise is judged by and what keeps it (null for nothing), or null when only the user can say:
 * own words, no amount, or a target that is gone.
 */
function judge(p: Promise_, l: Ledger, review: Review, around: Neighbours): { actual: Cents; because: Because | null } | null {
  if (p.kind === 'own_words' || p.amount === null) return null
  if (p.kind === 'pay_debt') {
    const account = accountOf(p, l)
    if (!account) return null
    const payments = paymentsTo(account, p, l, review, around)
    const actual = paidOff(account, payments)
    // Paying what the app said to pay is enough, even if new purchases then used part of it.
    const paidAsTold = p.payTold !== null && total(payments.map((t) => t.amount)) >= p.payTold
    const cleared = actual > 0 && isPaidOff(account, l) && !movedDebtAway(account, p, l)
    return { actual, because: actual >= p.amount ? 'amount' : cleared ? 'cleared' : paidAsTold ? 'paid_as_told' : null }
  }
  if (!l.jobs.some((j) => j.id === p.targetId)) return null
  if (p.kind === 'save') {
    const actual = saved(p, l, review)
    return { actual, because: actual >= p.amount ? 'amount' : null }
  }
  const actual = spent(p, l, review, around)
  return { actual, because: actual <= p.amount ? 'amount' : null }
}

/**
 * How a promise that is ready for review went, or null when only the user can say. Once a check-in has settled it, give
 * the moment that finished, so that this counts what it did.
 */
export function howItWent(
  p: Promise_,
  l: Ledger,
  reviewDate: string,
  { before = null, next = null }: Partial<Neighbours> = {},
  finishedAt: string | null = null,
): { actual: Cents; result: 'kept' | 'missed'; because: Because | null } | null {
  const judged = judge(p, l, { on: reviewDate, at: finishedAt }, { before, next })
  return judged && { ...judged, result: judged.because ? 'kept' : 'missed' }
}

/** What finishing a check-in records. `actual` is null when there is no number to judge by. */
export interface Settlement {
  result: 'kept' | 'missed'
  actual: Cents | null
  decidedBy: 'app' | 'user'
}

/**
 * The app's answer, or the user's where only they can say. A user can also say they kept what the app counts as
 * missed; the app's number stays beside it. Null while it needs an answer. `before` is the promise settled before it.
 */
export function settlement(
  p: Promise_,
  l: Ledger,
  reviewDate: string,
  said: 'kept' | 'missed' | null,
  before: Settled | null,
): Settlement | null {
  const went = howItWent(p, l, reviewDate, { before })
  if (went === null) return said && { result: said, actual: null, decidedBy: 'user' }
  const isOverruled = went.result === 'missed' && said === 'kept'
  return { result: isOverruled ? 'kept' : went.result, actual: went.actual, decidedBy: isOverruled ? 'user' : 'app' }
}

/**
 * What a settled promise's number would be now, when something since has changed it, or null. The result stays. `review`
 * is the day of the check-in that settled it and the moment that finished.
 */
export function changedSince(p: Promise_, l: Ledger, review: Settled['review'], around: Neighbours): Cents | null {
  if (p.result === 'open' || p.actual === null) return null
  const went = howItWent(p, l, review.on, around, review.at)
  if (went === null) return null
  const now = p.kind === 'save' ? went.actual - sinceReview(p, l, review, around.next) : went.actual
  return now === p.actual ? null : now
}

/**
 * Of what moved in or out of a job, up to the review day, the part made after the check-in that isn't about last week:
 * all of it when a new promise covers the job, and otherwise only money set aside, not money taken back out.
 */
function sinceReview(p: Promise_, l: Ledger, review: { on: string; at: string }, next: Promise_ | null): Cents {
  const after = putIn(p, l.assignments.filter((a) => Date.parse(a.createdAt) > Date.parse(review.at) && a.date <= review.on))
  return next && isSameAim(p, next) ? after : Math.max(0, after)
}

/**
 * How a promise stands. `reviewDate` is the day it is reviewed; before that, pass the later of
 * today and the day the next check-in is due (today alone would leave out today's spending).
 * `final` is for finishing the check-in: it settles whatever the app can judge. `before` is the promise settled before it.
 */
export function promiseProgress(
  p: Promise_,
  l: Ledger,
  reviewDate: string,
  final = false,
  before: Settled | null = null,
): { actual: Cents; result: 'open' | 'kept' | 'missed' } {
  const judged = judge(p, l, { on: reviewDate, at: null }, { before, next: null })
  if (judged === null) return { actual: 0, result: 'open' }
  const { actual } = judged
  const kept = judged.because !== null
  // A limit can only be lost before the end, the others only won.
  const decided = final || kept !== (p.kind === 'limit')
  return { actual, result: !decided ? 'open' : kept ? 'kept' : 'missed' }
}

/** How far from the promised amount it ended, never below zero: over a limit, or short of anything else. */
export function gapOf(p: Pick<Promise_, 'kind' | 'amount'>, actual: Cents): Cents {
  if (p.amount === null) return 0
  return Math.max(0, p.kind === 'limit' ? actual - p.amount : p.amount - actual)
}

/** What a card owes beyond the balance being paid off over time. Zero for a loan. */
export function newChargesOn(l: Ledger, accountId: string | null): Cents {
  const account = l.accounts.find((a) => a.id === accountId)
  return account?.kind === 'card' ? Math.max(0, 0 - accountBalance(l, account.id) - carriedDebt(l, account.id)) : 0
}

/** What must be paid for the promised amount to come off the debt: a card's new charges are paid first. */
export function payNeeded(p: Pick<Promise_, 'kind' | 'targetId' | 'amount'>, l: Ledger): Cents {
  if (p.kind !== 'pay_debt' || p.amount === null || !accountOf(p, l)) return 0
  return p.amount + newChargesOn(l, p.targetId)
}

/** "$150 to the Visa": what was promised, in a few words. */
export function promiseTitle({ kind, targetId, amount, text }: Pick<Promise_, 'kind' | 'targetId' | 'amount' | 'text'>, l: Ledger): string {
  if (kind === 'own_words' || amount === null) return text
  const rows = kind === 'pay_debt' ? l.accounts : l.jobs
  const name = rows.find((r) => r.id === targetId)?.name ?? 'something since removed'
  return kind === 'limit' ? `${name} under ${formatCents(amount)}` : `${formatCents(amount)} to ${name}`
}
