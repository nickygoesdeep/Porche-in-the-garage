import { addDays } from './dates.js'
import { accountBalance, carriedDebt } from './ledger.js'
import type { Account, Cents, Ledger, Txn } from './types.js'

/** `targetId` is a card or loan account for `pay_debt`, a job for `save` and `limit`. `amount` is positive. */
export interface Promise_ {
  id: string
  kind: 'pay_debt' | 'save' | 'limit' | 'own_words'
  targetId: string | null
  amount: Cents | null
  text: string
  madeOn: string
  madeAt: string
  result: 'open' | 'kept' | 'missed'
  actual: Cents | null
}

const total = (amounts: Cents[]): Cents => amounts.reduce((sum, amount) => sum + amount, 0)
const earlier = (a: string, b: string): string => (a < b ? a : b)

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

/**
 * What was paid off a card's carried debt, or into a loan. Unlike a limit, the review day counts.
 * Refunds and balance transfers are not payments.
 */
function paidOff(p: Promise_, l: Ledger, account: Account, reviewDate: string): Cents {
  const isCard = (id: string) => l.accounts.some((a) => a.id === id && a.kind === 'card')
  const fromCard = (t: Txn) =>
    l.txns.some((other) => other.transferId === t.transferId && other.id !== t.id && isCard(other.accountId))
  const rows = txnsSince(p, l, earlier(reviewDate, addDays(p.madeOn, 7))).filter(
    (t) => t.accountId === account.id && t.transferId !== null,
  )
  if (account.kind !== 'card') return total(rows.map((t) => Math.max(0, t.amount)))
  return total(rows.filter((t) => !fromCard(t)).map((t) => Math.max(0, t.debtPortion)))
}

/** Money assigned to the job less money moved out of it, from the moment of the promise. */
function saved(p: Promise_, l: Ledger, reviewDate: string): Cents {
  const since = l.assignments.filter((a) => Date.parse(a.createdAt) > Date.parse(p.madeAt) && a.date <= reviewDate)
  const sum = (key: 'toJobId' | 'fromJobId') => total(since.filter((a) => a[key] === p.targetId).map((a) => a.amount))
  return sum('toJobId') - sum('fromJobId')
}

const accountOf = (p: Promise_, l: Ledger): Account | undefined => l.accounts.find((a) => a.id === p.targetId)

/** The number a promise is judged by, or null when only the user can say: own words, or a target that is gone. */
function actualFor(p: Promise_, l: Ledger, reviewDate: string): Cents | null {
  if (p.kind === 'own_words') return null
  if (p.kind === 'pay_debt') {
    const account = accountOf(p, l)
    return account ? paidOff(p, l, account, reviewDate) : null
  }
  if (!l.jobs.some((j) => j.id === p.targetId)) return null
  return p.kind === 'limit' ? spent(p, l, reviewDate) : saved(p, l, reviewDate)
}

/**
 * How a promise stands. `reviewDate` is the day it is reviewed; until then, the day the next
 * check-in is due (passing today would leave out today's spending). `final` is for finishing the
 * check-in: it settles whatever the app can judge.
 */
export function promiseProgress(
  p: Promise_,
  l: Ledger,
  reviewDate: string,
  final = false,
): { actual: Cents; result: 'open' | 'kept' | 'missed' } {
  const actual = actualFor(p, l, reviewDate)
  if (actual === null || p.amount === null) return { actual: 0, result: 'open' }
  const kept = p.kind === 'limit' ? actual <= p.amount : actual >= p.amount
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
