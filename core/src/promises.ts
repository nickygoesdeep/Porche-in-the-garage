import { addDays, daysBetween } from './dates.js'
import { accountBalance, carriedDebt } from './ledger.js'
import type { Account, Cents, Ledger, Txn } from './types.js'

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

/** The week a promise covers: 7 days from the day it was made, or up to the day before the review if sooner. */
export function promiseWindow(p: Promise_, reviewDate: string): { from: string; to: string } {
  const to = earlier(addDays(p.madeOn, 6), addDays(reviewDate, -1))
  return { from: p.madeOn, to: to < p.madeOn ? p.madeOn : to }
}

/** The last day whose payments count toward a debt. Unlike a limit, the review day counts. */
const lastPayDay = (p: Promise_, reviewDate: string): string => earlier(reviewDate, addDays(p.madeOn, 7))

/** The days a promise is judged on, for showing. */
export function judgedPeriod(p: Promise_, reviewDate: string): { from: string; to: string } {
  if (p.kind === 'limit') return promiseWindow(p, reviewDate)
  return { from: p.madeOn, to: p.kind === 'pay_debt' ? lastPayDay(p, reviewDate) : reviewDate }
}

/** Counted transactions between two dates, without those already entered when the promise was made. */
function txnsSince(p: Promise_, l: Ledger, to: string): Txn[] {
  const known = (t: Txn) => t.date === p.madeOn && Date.parse(t.createdAt) < Date.parse(p.madeAt)
  return l.txns.filter((t) => t.counted && t.date >= p.madeOn && t.date <= to && !known(t))
}

/** Net of refunds, but never below zero. */
function spent(p: Promise_, l: Ledger, reviewDate: string): Cents {
  const splits = txnsSince(p, l, promiseWindow(p, reviewDate).to).flatMap((t) => t.splits)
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
function paymentsTo(account: Account, p: Promise_, l: Ledger, reviewDate: string): Txn[] {
  return txnsSince(p, l, lastPayDay(p, reviewDate)).filter(
    (t) => t.accountId === account.id && t.transferId !== null && t.amount > 0 && !isFromDebt(t, l),
  )
}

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
function saved(p: Promise_, l: Ledger, reviewDate: string): Cents {
  const since = l.assignments.filter((a) => Date.parse(a.createdAt) > Date.parse(p.madeAt) && a.date <= reviewDate)
  const sum = (key: 'toJobId' | 'fromJobId') => total(since.filter((a) => a[key] === p.targetId).map((a) => a.amount))
  return sum('toJobId') - sum('fromJobId')
}

const accountOf = (p: Pick<Promise_, 'targetId'>, l: Ledger): Account | undefined => l.accounts.find((a) => a.id === p.targetId)

/** Why it was kept: the amount itself, the debt being gone, or paying all that the app said to. */
type Because = 'amount' | 'cleared' | 'paid_as_told'

/**
 * The number a promise is judged by and what keeps it (null for nothing), or null when only the user can say:
 * own words, no amount, or a target that is gone.
 */
function judge(p: Promise_, l: Ledger, reviewDate: string): { actual: Cents; because: Because | null } | null {
  if (p.kind === 'own_words' || p.amount === null) return null
  if (p.kind === 'pay_debt') {
    const account = accountOf(p, l)
    if (!account) return null
    const payments = paymentsTo(account, p, l, reviewDate)
    const actual = paidOff(account, payments)
    // Paying what the app said to pay is enough, even if new purchases then used part of it.
    const paidAsTold = p.payTold !== null && total(payments.map((t) => t.amount)) >= p.payTold
    const cleared = actual > 0 && isPaidOff(account, l) && !movedDebtAway(account, p, l)
    return { actual, because: actual >= p.amount ? 'amount' : cleared ? 'cleared' : paidAsTold ? 'paid_as_told' : null }
  }
  if (!l.jobs.some((j) => j.id === p.targetId)) return null
  if (p.kind === 'save') {
    const actual = saved(p, l, reviewDate)
    return { actual, because: actual >= p.amount ? 'amount' : null }
  }
  const actual = spent(p, l, reviewDate)
  return { actual, because: actual <= p.amount ? 'amount' : null }
}

/** How a promise that is ready for review went, or null when only the user can say. */
export function howItWent(
  p: Promise_,
  l: Ledger,
  reviewDate: string,
): { actual: Cents; result: 'kept' | 'missed'; because: Because | null } | null {
  const judged = judge(p, l, reviewDate)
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
 * missed; the app's number stays beside it. Null while it needs an answer.
 */
export function settlement(p: Promise_, l: Ledger, reviewDate: string, said: 'kept' | 'missed' | null): Settlement | null {
  const went = howItWent(p, l, reviewDate)
  if (went === null) return said && { result: said, actual: null, decidedBy: 'user' }
  const isOverruled = went.result === 'missed' && said === 'kept'
  return { result: isOverruled ? 'kept' : went.result, actual: went.actual, decidedBy: isOverruled ? 'user' : 'app' }
}

/**
 * What a settled promise's number would be now, when something entered late has changed it, or null. The result stays.
 * Saving is left out: moves between jobs are never entered late.
 */
export function changedSince(p: Promise_, l: Ledger, reviewDate: string): Cents | null {
  if (p.result === 'open' || p.actual === null || p.kind === 'save') return null
  const now = howItWent(p, l, reviewDate)
  return now === null || now.actual === p.actual ? null : now.actual
}

/**
 * How a promise stands. `reviewDate` is the day it is reviewed; before that, pass the later of
 * today and the day the next check-in is due (today alone would leave out today's spending).
 * `final` is for finishing the check-in: it settles whatever the app can judge.
 */
export function promiseProgress(
  p: Promise_,
  l: Ledger,
  reviewDate: string,
  final = false,
): { actual: Cents; result: 'open' | 'kept' | 'missed' } {
  const judged = judge(p, l, reviewDate)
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
