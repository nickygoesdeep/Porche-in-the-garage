import type { Account, AccountKind, Assignment, Cents, Ledger, Snapshot } from './types.js'

const CASH_KINDS: readonly AccountKind[] = ['checking', 'savings', 'cash']
const TRACKED_KINDS: readonly AccountKind[] = ['loan', 'investment', 'property', 'other']

const total = (amounts: Cents[]): Cents => amounts.reduce((sum, amount) => sum + amount, 0)

function findAccount(l: Ledger, accountId: string): Account {
  const account = l.accounts.find((a) => a.id === accountId)
  if (!account) throw new Error('Unknown account')
  return account
}

/** The rows on an account that affect money. */
export const countedOn = (l: Ledger, accountId: string) => l.txns.filter((t) => t.counted && t.accountId === accountId)

/** Orders entries by date, then by when they were created (timestamps may be spelled in different zones). */
export function compareEntries(a: { date: string; createdAt: string }, b: { date: string; createdAt: string }): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1
  return Date.parse(a.createdAt) - Date.parse(b.createdAt)
}

/** Balances dated before the account's start are history; the starting balance is newer. */
function latestSnapshot(l: Ledger, account: Account): Snapshot | undefined {
  return l.snapshots
    .filter((s) => s.accountId === account.id && s.date >= account.startDate)
    .toSorted(compareEntries)
    .at(-1)
}

/** Spendable: start plus counted rows. Tracked: the last balance entered plus counted rows since. */
export function accountBalance(l: Ledger, accountId: string): Cents {
  const account = findAccount(l, accountId)
  const rows = countedOn(l, accountId)
  const entered = TRACKED_KINDS.includes(account.kind) ? latestSnapshot(l, account) : undefined
  if (!entered) return account.startBalance + total(rows.map((t) => t.amount))
  return entered.balance + total(rows.filter((t) => compareEntries(t, entered) > 0).map((t) => t.amount))
}

/** What is owed on a card: negative when the card is in credit. */
const owedOn = (l: Ledger, cardId: string): Cents => 0 - accountBalance(l, cardId)

/** Starting carried debt less every recorded debt portion, before limiting it to what is owed. */
export function recordedCarriedDebt(l: Ledger, cardId: string): Cents {
  return findAccount(l, cardId).startCarriedDebt - total(countedOn(l, cardId).map((t) => t.debtPortion))
}

/**
 * The part of a card's balance being paid over time, which is left out of free money.
 * Never more than is owed, so editing or deleting old rows can't overstate free money.
 */
export function carriedDebt(l: Ledger, cardId: string): Cents {
  return Math.min(Math.max(0, recordedCarriedDebt(l, cardId)), Math.max(0, owedOn(l, cardId)))
}

/** Money assigned to a job less what was spent from it. Negative when overspent. */
export function jobAvailable(l: Ledger, jobId: string): Cents {
  const movedIn = l.assignments.filter((a) => a.toJobId === jobId).map((a) => a.amount)
  const movedOut = l.assignments.filter((a) => a.fromJobId === jobId).map((a) => a.amount)
  const activity = l.txns
    .filter((t) => t.counted)
    .flatMap((t) => t.splits)
    .filter((s) => s.jobId === jobId)
    .map((s) => s.amount)
  return total(movedIn) - total(movedOut) + total(activity)
}

/** The one equation. `noJobYet` is free money; below zero, more is assigned than exists. */
export function summary(l: Ledger): {
  cash: Cents
  cardNew: Cents
  spendable: Cents
  noJobYet: Cents
  netWorth: Cents
} {
  const cash = total(l.accounts.filter((a) => CASH_KINDS.includes(a.kind)).map((a) => accountBalance(l, a.id)))
  const cardNew = total(
    l.accounts.filter((a) => a.kind === 'card').map((a) => owedOn(l, a.id) - carriedDebt(l, a.id)),
  )
  const spendable = cash - cardNew
  // An overspent job has already taken its shortfall out of spendable, so it holds zero, not less.
  // Archived jobs still hold their money.
  const held = total(l.jobs.map((j) => Math.max(0, jobAvailable(l, j.id))))
  return {
    cash,
    cardNew,
    spendable,
    noJobYet: spendable - held,
    netWorth: total(l.accounts.map((a) => accountBalance(l, a.id))),
  }
}

/** Whether money the user already has covers this move. Covering an overspent job is always free. */
export function canAssign(l: Ledger, a: Pick<Assignment, 'fromJobId' | 'toJobId' | 'amount'>): boolean {
  if (!Number.isSafeInteger(a.amount) || a.amount <= 0 || a.fromJobId === a.toJobId) return false
  if (a.fromJobId !== null && jobAvailable(l, a.fromJobId) < a.amount) return false

  const proposed: Assignment = { ...a, id: '', date: '', createdAt: '' }
  const after = summary({ ...l, assignments: [...l.assignments, proposed] }).noJobYet
  return after >= 0 || after >= summary(l).noJobYet
}
