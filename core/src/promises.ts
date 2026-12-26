import { addDays, daysBetween } from './dates.js'
import { accountBalance, carriedDebt } from './ledger.js'
import type { Account, Cents, Ledger, Txn } from './types.js'

/**
 * `targetId` is a card or loan account for `pay_debt`, a job for `save` and `limit`. `amount` is positive.
 * `payTold` is `payNeeded` at the moment a `pay_debt` promise was made, kept as it was; null for other kinds.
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

/**
 * The payments into a card or loan that can count toward a promise. Unlike a limit, the review day
 * counts. Refunds and money from another card or loan are not payments.
 */
function paymentsTo(account: Account, p: Promise_, l: Ledger, reviewDate: string): Txn[] {
  return txnsSince(p, l, earlier(reviewDate, addDays(p.madeOn, 7))).filter(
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

const accountOf = (p: Promise_, l: Ledger): Account | undefined => l.accounts.find((a) => a.id === p.targetId)

/**
 * The number a promise is judged by and whether that keeps it, or null when only the user can say:
 * own words, no amount, or a target that is gone.
 */
function judge(p: Promise_, l: Ledger, reviewDate: string): { actual: Cents; kept: boolean } | null {
  if (p.kind === 'own_words' || p.amount === null) return null
  if (p.kind === 'pay_debt') {
    const account = accountOf(p, l)
    if (!account) return null
    const payments = paymentsTo(account, p, l, reviewDate)
    const actual = paidOff(account, payments)
    // Paying what the app said to pay is enough, even if new purchases then used part of it.
    const paidAsTold = p.payTold !== null && total(payments.map((t) => t.amount)) >= p.payTold
    const cleared = actual > 0 && isPaidOff(account, l) && !movedDebtAway(account, p, l)
    return { actual, kept: actual >= p.amount || paidAsTold || cleared }
  }
  if (!l.jobs.some((j) => j.id === p.targetId)) return null
  if (p.kind === 'save') {
    const actual = saved(p, l, reviewDate)
    return { actual, kept: actual >= p.amount }
  }
  const actual = spent(p, l, reviewDate)
  return { actual, kept: actual <= p.amount }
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
  const { actual, kept } = judged
  // A limit can only be lost before the end, the others only won.
  const decided = final || kept !== (p.kind === 'limit')
  return { actual, result: !decided ? 'open' : kept ? 'kept' : 'missed' }
}

/** What must be paid for the promised amount to come off the debt: a card's new charges are paid first. */
export function payNeeded(p: Promise_, l: Ledger): Cents {
  const account = accountOf(p, l)
  if (p.kind !== 'pay_debt' || p.amount === null || !account) return 0
  if (account.kind !== 'card') return p.amount
  const newCharges = 0 - accountBalance(l, account.id) - carriedDebt(l, account.id)
  return p.amount + Math.max(0, newCharges)
}
