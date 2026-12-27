import { hasJobs } from './activity.js'
import { balanceTransferPortion, splitCardCredit } from './cards.js'
import { accountBalance, carriedDebt, isTracked, summary } from './ledger.js'
import type { Cents, Ledger, Split, Txn } from './types.js'

export interface PlannedTransfer {
  fromAccountId: string
  toAccountId: string
  /** Positive. */
  amount: Cents
  date: string
}

interface Options {
  /** The part that comes off a card's old balance, if the person says it themselves. */
  debtPart?: Cents
  /** Rows to leave out, because this replaces them or joins them. */
  without?: string[]
  /** On an account's first day, whether it counts rather than being in the starting balance already. */
  countsOnStart?: boolean
  /** Whether the money-out row counts, where that is known. Otherwise its date says. */
  outCounts?: boolean
}

/**
 * How a transfer has to be recorded. `spending` is the part that leaves the person's everyday money and so
 * can come out of jobs: any of them, only the debt job of one card, or none.
 */
export interface TransferPlan {
  outDebtPortion: Cents
  inDebtPortion: Cents
  spending: Cents
  jobs: 'none' | 'any' | { debtOf: string }
}

const counts = (l: Ledger, accountId: string, date: string, countsOnStart = false): boolean => {
  const { startDate } = l.accounts.find((a) => a.id === accountId)!
  return date > startDate || (countsOnStart && date === startDate)
}

/** What a card owed at the end of that day. */
function cardOn(l: Ledger, cardId: string, date: string, without: string[] = []): { owed: Cents; carried: Cents } {
  const then = { ...l, txns: l.txns.filter((t) => t.date <= date && !without.includes(t.id)) }
  return { owed: 0 - accountBalance(then, cardId), carried: carriedDebt(then, cardId) }
}

/** How much of a card's balance was old on that day. Zero on other accounts, and before the card counts. */
export function carriedOn(l: Ledger, accountId: string, date: string, { without, countsOnStart }: Omit<Options, 'debtPart'> = {}): Cents {
  const isCard = l.accounts.some((a) => a.id === accountId && a.kind === 'card')
  return isCard && counts(l, accountId, date, countsOnStart) ? cardOn(l, accountId, date, without).carried : 0
}

/** The part of a payment or refund on a card that comes off its old balance. New charges are paid first. Zero elsewhere. */
export function cardCreditPart(
  l: Ledger,
  { accountId, amount, date }: { accountId: string; amount: Cents; date: string },
  { without, countsOnStart }: Omit<Options, 'debtPart'> = {},
): Cents {
  const isCard = l.accounts.some((a) => a.id === accountId && a.kind === 'card')
  if (!isCard || amount <= 0 || !counts(l, accountId, date, countsOnStart)) return 0
  const { owed, carried } = cardOn(l, accountId, date, without)
  return splitCardCredit(amount, owed, carried).debtPart
}

/** The part of a row that came off a card's old balance, or null for one that isn't money in on a card. */
export function offOldBalance(l: Ledger, t: Txn): Cents | null {
  if (t.amount <= 0 || !l.accounts.some((a) => a.id === t.accountId && a.kind === 'card')) return null
  if (t.confirmed || t.transferId !== null) return t.debtPortion
  // Of several on one day, each finds the new charges that the ones before it left.
  const later = l.txns.filter((o) => o.accountId === t.accountId && o.date === t.date && o.amount > 0 && isAfter(o, t))
  return cardCreditPart(l, t, { without: [t.id, ...later.map((o) => o.id)], countsOnStart: t.counted })
}
const isAfter = (a: Txn, b: Txn): boolean => (a.createdAt === b.createdAt ? a.id > b.id : a.createdAt > b.createdAt)

/**
 * How much of the money in among these rows can be given a job now: what it added to the free money, but never more than
 * the free money there is. Taking the rows out and looking again counts everything else that they changed, such as a
 * payment after a refund that then came off the old balance. Half of a transfer brought nothing in, so it is left out.
 */
export function availableFrom(l: Ledger, rows: Txn[]): Cents {
  const moneyIn = new Set(rows.filter((t) => t.amount > 0 && hasJobs(l, t)).map((t) => t.id))
  const now = summary(l).noJobYet
  const added = now - summary({ ...l, txns: l.txns.filter((t) => !moneyIn.has(t.id)) }).noJobYet
  return Math.max(0, Math.min(added, now))
}

export function planTransfer(l: Ledger, t: PlannedTransfer, options: Options = {}): TransferPlan {
  const { fromAccountId, toAccountId, amount, date } = t
  const kindOf = (id: string) => l.accounts.find((a) => a.id === id)!.kind
  const [from, to] = [kindOf(fromAccountId), kindOf(toAccountId)]
  const nothing: TransferPlan = { outDebtPortion: 0, inDebtPortion: 0, spending: 0, jobs: 'none' }

  // Money that left before its account started was never in anyone's jobs.
  const canSpend = !isTracked(from) && (options.outCounts ?? counts(l, fromAccountId, date, options.countsOnStart))
  if (isTracked(to)) return canSpend ? { ...nothing, spending: amount, jobs: 'any' } : nothing
  if (to !== 'card' || !counts(l, toAccountId, date, options.countsOnStart)) return nothing
  if (from === 'card') {
    const moved = options.debtPart ?? balanceTransferPortion(amount, cardOn(l, toAccountId, date, options.without).carried)
    return moved === 0 ? nothing : { ...nothing, outDebtPortion: -moved, inDebtPortion: moved }
  }
  const debtPart = options.debtPart ?? cardCreditPart(l, { accountId: toAccountId, amount, date }, options)
  if (debtPart === 0 || !canSpend) return { ...nothing, inDebtPortion: debtPart }
  return { ...nothing, inDebtPortion: debtPart, spending: debtPart, jobs: { debtOf: toAccountId } }
}

/** The job that pays off this card or loan, if there is one. */
export const debtJobOf = (l: Ledger, accountId: string): string | null =>
  l.jobs.find((j) => j.kind === 'debt' && j.accountId === accountId && !j.archived)?.id ?? null

/** The jobs of the money-out row. `jobId` is the person's choice, where the plan lets them choose any. */
export function transferSplits(l: Ledger, { spending, jobs }: TransferPlan, amount: Cents, jobId: string | null): Split[] {
  const from = jobs === 'none' ? null : jobs === 'any' ? jobId : debtJobOf(l, jobs.debtOf)
  if (from === null) return [{ jobId: null, amount: -amount }]
  const rest = amount - spending
  return [{ jobId: from, amount: -spending }, ...(rest > 0 ? [{ jobId: null, amount: -rest }] : [])]
}
