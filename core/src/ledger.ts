import type { Account, AccountKind, Assignment, Cents, Job, Ledger, Snapshot, Txn } from './types.js'

const CASH_KINDS: readonly AccountKind[] = ['checking', 'savings', 'cash']
/** Their money can be given jobs. */
export const SPENDABLE_KINDS: readonly AccountKind[] = [...CASH_KINDS, 'card']
export const TRACKED_KINDS: readonly AccountKind[] = ['loan', 'investment', 'property', 'other']

/** Counts toward net worth only, so its money has no jobs. */
export const isTracked = (kind: AccountKind): boolean => TRACKED_KINDS.includes(kind)

const total = (amounts: Cents[]): Cents => amounts.reduce((sum, amount) => sum + amount, 0)

function findAccount(l: Ledger, accountId: string): Account {
  const account = l.accounts.find((a) => a.id === accountId)
  if (!account) throw new Error('Unknown account')
  return account
}

const countedOn = (l: Ledger, accountId: string) => l.txns.filter((t) => t.counted && t.accountId === accountId)

/** Orders entries by date, then by when they were created (timestamps may be spelled in different zones). */
function compareEntries(a: { date: string; createdAt: string }, b: { date: string; createdAt: string }): number {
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

/**
 * The date to enter a balance on so that it is the one that counts: today, unless the account starts later or has a later
 * balance already, which a change of timezone can bring about by moving today back a day.
 */
export function balanceDate(l: Ledger, accountId: string, today: string): string {
  const account = findAccount(l, accountId)
  const last = isTracked(account.kind) ? latestSnapshot(l, account)?.date : undefined
  return [today, account.startDate, last ?? ''].toSorted().at(-1)!
}

/** Whether this row counts on top of a balance entered on its own date, because the balance was entered first. */
export function isOnSameDayBalance(l: Ledger, row: Txn): boolean {
  const account = findAccount(l, row.accountId)
  const entered = isTracked(account.kind) ? latestSnapshot(l, account) : undefined
  return row.counted && entered !== undefined && entered.date === row.date && compareEntries(row, entered) > 0
}

/** Spendable: start plus counted rows. Tracked: the last balance entered plus counted rows since. */
export function accountBalance(l: Ledger, accountId: string): Cents {
  const account = findAccount(l, accountId)
  const rows = countedOn(l, accountId)
  const entered = isTracked(account.kind) ? latestSnapshot(l, account) : undefined
  if (!entered) return account.startBalance + total(rows.map((t) => t.amount))
  return entered.balance + total(rows.filter((t) => compareEntries(t, entered) > 0).map((t) => t.amount))
}

/** What is owed on a card: negative when the card is in credit. */
const owedOn = (l: Ledger, cardId: string): Cents => 0 - accountBalance(l, cardId)

/**
 * The order card rows are replayed in. Dates have no time of day, so within one date what raises
 * the balance comes before what lowers it, and debt moved in comes before purchases. That last
 * part matters only for a card in credit: its credit then goes towards the debt, so a purchase
 * the same day can't use the credit first and raise free money.
 * Compares only what the rows say, never when they were entered.
 */
function compareCardRows(a: Txn, b: Txn): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1
  return Number(a.amount > 0) - Number(b.amount > 0) || a.debtPortion - b.debtPortion || a.amount - b.amount
}

/**
 * The part of a card's balance being paid over time, which is left out of free money.
 * Worked out afresh from the rows, so the same rows always give the same answer however the user
 * got there. It can never exceed what is owed at any point: a payment with no new charges left
 * to cover has paid off carried debt, whatever was recorded on it.
 */
export function carriedDebt(l: Ledger, cardId: string): Cents {
  const { startBalance, startCarriedDebt } = findAccount(l, cardId)
  let owed = 0 - startBalance
  const withinOwed = (amount: Cents): Cents => Math.min(Math.max(0, amount), Math.max(0, owed))
  let carried = withinOwed(startCarriedDebt)
  for (const row of countedOn(l, cardId).toSorted(compareCardRows)) {
    owed -= row.amount
    carried = withinOwed(carried - row.debtPortion)
  }
  return carried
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

/** `jobAvailable` of every job, in one pass, since each looks through years of rows. */
export function allAvailable(l: Ledger): Map<string, Cents> {
  const held = new Map(l.jobs.map((j) => [j.id, 0]))
  const add = (jobId: string | null, amount: Cents) => {
    const now = jobId === null ? undefined : held.get(jobId)
    if (now !== undefined) held.set(jobId!, now + amount)
  }
  for (const a of l.assignments) {
    add(a.toJobId, a.amount)
    add(a.fromJobId, -a.amount)
  }
  for (const t of l.txns) if (t.counted) for (const s of t.splits) add(s.jobId, s.amount)
  return held
}

/**
 * For each job, the ledger with only the rows that say anything about that job, in the order they were in: its own, and
 * those of the account it pays off. Every rule about one job gives the same answer there, without going through the rest.
 */
export function ledgersByJob(l: Ledger): Map<string, Ledger> {
  const own = new Map(l.jobs.map((j) => [j.id, { ...l, txns: [] as Txn[], assignments: [] as Assignment[] }]))
  const payers = l.jobs.filter((j) => j.accountId !== null)
  for (const t of l.txns) {
    const about = new Set([...t.splits.map((s) => s.jobId), ...payers.filter((j) => j.accountId === t.accountId).map((j) => j.id)])
    for (const id of about) if (id !== null) own.get(id)?.txns.push(t)
  }
  for (const a of l.assignments) for (const id of new Set([a.fromJobId, a.toJobId])) if (id !== null) own.get(id)?.assignments.push(a)
  return own
}

/** Jobs below zero, and by how much. */
export function overspentJobs(l: Ledger): { job: Job; by: Cents }[] {
  const held = allAvailable(l)
  return l.jobs.map((job) => ({ job, by: 0 - held.get(job.id)! })).filter(({ by }) => by > 0)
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
  const held = total([...allAvailable(l).values()].map((available) => Math.max(0, available)))
  return {
    cash,
    cardNew,
    spendable,
    noJobYet: spendable - held,
    netWorth: total(l.accounts.map((a) => accountBalance(l, a.id))),
  }
}

/**
 * How far free money is below zero. `fromJobs` is as much of it as jobs hold and could give back. `short` is
 * the rest: cash less new card charges is itself below zero by that much, so no job can make it up.
 */
export function missingMoney(l: Ledger): { total: Cents; fromJobs: Cents; short: Cents } {
  const { noJobYet, spendable } = summary(l)
  const missing = Math.max(0, 0 - noJobYet)
  const short = Math.min(missing, Math.max(0, 0 - spendable))
  return { total: missing, fromJobs: missing - short, short }
}

/** What there is at one end of a move: a job's money, or the free money for null. */
export const availableIn = (l: Ledger, jobId: string | null): Cents =>
  jobId === null ? summary(l).noJobYet : jobAvailable(l, jobId)

export type Move = Pick<Assignment, 'fromJobId' | 'toJobId' | 'amount'>

/** The ledger as it would be with this move made. */
export const afterMove = (l: Ledger, { fromJobId, toJobId, amount }: Move, date = ''): Ledger => ({
  ...l,
  assignments: [...l.assignments, { id: '', fromJobId, toJobId, amount, date, createdAt: '' }],
})

/** The moves in order, each with what its two ends will hold once the ones before it are made. */
export function withFigures(l: Ledger, moves: Move[]): (Move & { seen: { from: Cents; to: Cents } })[] {
  let now = l
  return moves.map(({ fromJobId, toJobId, amount }) => {
    const seen = { from: availableIn(now, fromJobId), to: availableIn(now, toJobId) }
    now = afterMove(now, { fromJobId, toJobId, amount })
    return { fromJobId, toJobId, amount, seen }
  })
}

/** The largest amount `canAssign` allows between these two, or 0. Covering overspending takes none of the free money. */
export function mostToMove(l: Ledger, fromJobId: string | null, toJobId: string | null): Cents {
  const there = Math.max(0, availableIn(l, fromJobId))
  if (fromJobId !== null || toJobId === null) return there
  return there + Math.max(0, 0 - jobAvailable(l, toJobId))
}

/** Whether money the user already has covers this move. Covering an overspent job is always free. */
export function canAssign(l: Ledger, a: Move): boolean {
  if (!Number.isSafeInteger(a.amount) || a.amount <= 0 || a.fromJobId === a.toJobId) return false
  if (a.fromJobId !== null && jobAvailable(l, a.fromJobId) < a.amount) return false

  const after = summary(afterMove(l, a)).noJobYet
  return after >= 0 || after >= summary(l).noJobYet
}
