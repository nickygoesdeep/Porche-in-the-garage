import { placeOf } from '../../../core/src/activity.js'
import { NO_JOB } from '../../../core/src/activityList.js'
import { withEdit, withNew } from '../../../core/src/changes.js'
import { daysBetween } from '../../../core/src/dates.js'
import { TRANSFER_DAYS } from '../../../core/src/dedupe.js'
import { isTracked } from '../../../core/src/ledger.js'
import { formatCents } from '../../../core/src/money.js'
import { carriedOn, debtJobOf, planTransfer, transferSplits, type TransferPlan } from '../../../core/src/transfers.js'
import type { Cents, Ledger, Split, Txn } from '../../../core/src/types.js'
import type { NewTransfer, TransferPatch } from '../../../data/writes.js'
import { CHOOSE_JOB, dateProblem, jobStillThere } from './txnFields.js'
import { moneyText, readMoney } from './typedMoney.js'

export interface TransferFields {
  from: string
  to: string
  amount: string
  date: string
  description: string
  /** What comes off a card's old balance, once they say it themselves. Until then it is worked out. */
  debtPart: string | null
  /** The job it comes from, where any can be chosen: an id, `NO_JOB`, or null until they choose. */
  choice: string | null
  /** On the first day of the account it came from, or went to: that starting balance had it already. */
  fromInStart: boolean
  toInStart: boolean
}

export type TransferErrors = Partial<Record<'from' | 'to' | 'amount' | 'date' | 'debtPart' | 'choice', string>>
type Halves = [out: Txn, back: Txn]

export const emptyTransferFields = (today: string): TransferFields => ({
  from: '', to: '', amount: '', date: today, description: '', debtPart: null, choice: null, fromInStart: false, toInStart: false,
})

type Side = Pick<Txn, 'date' | 'counted'>
const isFirstDay = (l: Ledger, accountId: string, date: string): boolean => l.accounts.some((a) => a.id === accountId && a.startDate === date)

/**
 * The day of each row, and whether it counts: money out, then money in. The two rows of a transfer that is there can
 * differ in both. A new day goes for both, and each has its own answer about the starting balance.
 */
function sidesOf(l: Ledger, f: TransferFields, seen?: Halves): [Side, Side] {
  const sameDay = seen !== undefined && f.date === seen[0].date
  const side = (accountId: string, inStart: boolean, row: Txn | undefined): Side => {
    const date = sameDay && row ? row.date : f.date
    return { date, counted: placeOf(l, { accountId, date, inStart }).counted }
  }
  return [side(f.from, f.fromInStart, seen?.[0]), side(f.to, f.toInStart, seen?.[1])]
}

export interface Outline {
  /** Null until there are two accounts and an amount. */
  plan: TransferPlan | null
  /** Whether this is the first day of the account it came from, and of the one it went to. */
  asksIfInStart: { from: boolean; to: boolean }
  /** The most that can come off the old balance. Above zero, the form asks how much does. */
  mostDebt: Cents
  /** The job chosen, or the one that is there to pay this debt off. Empty when neither. */
  choice: string
}

/** What the form has to ask, worked out from what is filled in so far. `seen` is the transfer being changed. */
export function outlineOf(l: Ledger, f: TransferFields, seen?: Halves): Outline {
  const amount = readMoney(f.amount)
  const choice = jobStillThere(l, f.choice ?? debtJobOf(l, f.to) ?? '')
  const [out, back] = sidesOf(l, f, seen)
  const asksIfInStart = { from: isFirstDay(l, f.from, out.date), to: isFirstDay(l, f.to, back.date) }
  const cents = 'cents' in amount ? amount.cents : 0
  const known = [f.from, f.to].every((id) => l.accounts.some((a) => a.id === id))
  if (cents === 0 || !known || f.from === f.to || f.date === '') return { plan: null, asksIfInStart, mostDebt: 0, choice }

  const without = seen?.map((t) => t.id) ?? []
  const countsOnStart = back.counted
  // Left alone, an old transfer keeps the part it was saved with, whatever has happened since.
  const kept = seen && isUnmoved(l, seen, f, cents) ? seen[1].debtPortion : undefined
  const mostDebt = Math.max(kept ?? 0, Math.min(cents, carriedOn(l, f.to, back.date, { without, countsOnStart })))
  // Only while the form asks for it: what was typed stays behind when the date or accounts take the question away.
  const typed = f.debtPart === null || mostDebt === 0 ? null : readMoney(f.debtPart)
  const debtPart = typed && 'cents' in typed ? typed.cents : kept
  const plan = planTransfer(
    l,
    { fromAccountId: f.from, toAccountId: f.to, amount: cents, date: back.date },
    { without, countsOnStart, outCounts: out.counted, ...(debtPart !== undefined && { debtPart }) },
  )
  return { plan, asksIfInStart, mostDebt, choice }
}

/** Whether everything that decides a transfer's parts is still as it was saved. */
const isUnmoved = (l: Ledger, seen: Halves, f: TransferFields, cents: Cents): boolean =>
  seen[0].amount === -cents && seen[0].date === f.date && f.debtPart === null && sidesOf(l, f, seen).every((side, i) => side.counted === seen[i]!.counted)

export function readTransferFields(
  l: Ledger,
  f: TransferFields,
  today: string,
  seen?: Halves,
): { value: Omit<NewTransfer, 'key'> } | { errors: TransferErrors } {
  const errors: TransferErrors = {}
  if (f.from === '') errors.from = 'Choose where it came from.'
  if (f.to === '') errors.to = 'Choose where it went.'
  else if (f.to === f.from) errors.to = 'Choose a different account.'
  const amount = readMoney(f.amount)
  if ('problem' in amount) errors.amount = amount.problem
  else if (amount.cents === 0) errors.amount = 'Type an amount above $0.'
  const date = dateProblem(f.date, today, seen?.[0].date)
  if (date) errors.date = date

  const { plan, asksIfInStart, mostDebt, choice } = outlineOf(l, f, seen)
  if (plan && mostDebt > 0 && f.debtPart !== null) {
    const part = readMoney(f.debtPart)
    if ('problem' in part) errors.debtPart = part.problem
    else if (part.cents > mostDebt) errors.debtPart = `It can be at most ${formatCents(mostDebt)}.`
  }
  if (plan?.jobs === 'any' && choice === '') errors.choice = CHOOSE_JOB
  if (Object.keys(errors).length > 0 || !plan || 'problem' in amount) return { errors }

  const keepsSplits = seen && isUnmoved(l, seen, f, amount.cents) && f.choice === null
  return {
    value: {
      fromAccountId: f.from, toAccountId: f.to, amount: amount.cents, date: f.date, description: f.description.trim() || defaultName(l, f.to),
      counted: !((asksIfInStart.from && f.fromInStart) || (asksIfInStart.to && f.toInStart)), outDebtPortion: plan.outDebtPortion, inDebtPortion: plan.inDebtPortion,
      splits: keepsSplits ? seen[0].splits : transferSplits(l, plan, amount.cents, choice === NO_JOB ? null : choice),
    },
  }
}

/** The ledger with this transfer in it, for showing what it does before it is saved. */
export function withTransfer(l: Ledger, f: TransferFields, t: Omit<NewTransfer, 'key'>, seen?: Halves): Ledger {
  const [outSide, backSide] = sidesOf(l, f, seen)
  const out = { ...outSide, amount: -t.amount, debtPortion: t.outDebtPortion ?? 0, splits: t.splits ?? [] }
  const back = { ...backSide, amount: t.amount, debtPortion: t.inDebtPortion ?? 0, splits: [] }
  if (seen) return withEdit(withEdit(l, seen[0].id, out), seen[1].id, back)
  return withNew(l, { ...out, accountId: t.fromAccountId, transferId: 'new' }, { ...back, accountId: t.toAccountId, transferId: 'new' })
}

/** What a transfer to this account is called when they don't say. */
export const defaultName = (l: Ledger, to: string): string => {
  const kind = l.accounts.find((a) => a.id === to)?.kind
  return kind === 'card' ? 'Card payment' : kind === 'loan' ? 'Loan payment' : 'Transfer'
}

/** The form filled in with a transfer as it is. */
export function fieldsOfTransfer(l: Ledger, [out, back]: Halves): TransferFields {
  const to = l.accounts.find((a) => a.id === back.accountId)
  const from = l.accounts.find((a) => a.id === out.accountId)
  return {
    from: out.accountId, to: back.accountId, amount: moneyText(out.amount), date: out.date, description: out.description, debtPart: null,
    choice: to && from && isTracked(to.kind) && !isTracked(from.kind) ? (out.splits[0]?.jobId ?? NO_JOB) : null,
    fromInStart: !out.counted && isFirstDay(l, out.accountId, out.date),
    toInStart: !back.counted && isFirstDay(l, back.accountId, back.date),
  }
}

/** Only what differs from the transfer as it is. The two rows can have different days, which stay unless the day is changed. */
export function transferPatch(l: Ledger, seen: Halves, f: TransferFields, value: Omit<NewTransfer, 'key'>): TransferPatch {
  const [out, back] = seen
  const [outSide, backSide] = sidesOf(l, f, seen)
  const { date, description, amount, outDebtPortion, inDebtPortion, splits } = value
  return {
    amount, outDebtPortion, inDebtPortion, splits,
    ...(date !== out.date && { date }),
    ...(description !== out.description && { description }),
    ...((date !== out.date || outSide.counted !== out.counted || backSide.counted !== back.counted) && { outCounted: outSide.counted, inCounted: backSide.counted }),
  }
}

/** One of the person's rows as half of a move to or from another account. */
export interface AsTransfer {
  /** The other half, if it is there already. */
  partner: Txn | null
  /** It isn't there, and this was the other account's first day, so its starting balance may have the money already. */
  asksIfInStart: boolean
  /** Whether the other half counts, or will once it is added. */
  otherCounts: boolean
  plan: TransferPlan
  outDebtPortion: Cents
  inDebtPortion: Cents
  splits: Split[]
}

/** `inStart` is their answer for the other half. Until they give one, it is as for the row that is there. */
export function asTransfer(l: Ledger, row: Txn, otherId: string, choice?: string, inStart = !row.counted): AsTransfer {
  const gap = (t: Txn) => Math.abs(daysBetween(t.date, row.date))
  const partner =
    l.txns
      .filter((t) => t.accountId === otherId && t.amount === -row.amount && t.transferId === null && !t.adjustment && gap(t) <= TRANSFER_DAYS)
      .toSorted((a, b) => gap(a) - gap(b))[0] ?? null
  const place = placeOf(l, { accountId: otherId, date: row.date, inStart })
  const otherCounts = partner?.counted ?? place.counted
  return { partner, asksIfInStart: !partner && place.isFirstDay, otherCounts, ...planOf(l, row, otherId, partner, otherCounts, choice) }
}

/** The same for two rows that are both there. */
export const joinPlan = (l: Ledger, out: Txn, back: Txn, choice?: string) => planOf(l, out, back.accountId, back, back.counted, choice)

type Parts = Omit<AsTransfer, 'partner' | 'asksIfInStart' | 'otherCounts'>
function planOf(l: Ledger, row: Txn, otherId: string, partner: Txn | null, otherCounts: boolean, choice?: string): Parts {
  const isOut = row.amount < 0
  const [from, to] = isOut ? [row.accountId, otherId] : [otherId, row.accountId]
  const [outCounts, backCounts] = isOut ? [row.counted, otherCounts] : [otherCounts, row.counted]
  const amount = Math.abs(row.amount)
  const plan = planTransfer(
    l,
    { fromAccountId: from, toAccountId: to, amount, date: (isOut ? partner : row)?.date ?? row.date },
    { without: partner ? [row.id, partner.id] : [row.id], countsOnStart: backCounts, outCounts },
  )
  const jobId = choice === undefined || choice === '' ? debtJobOf(l, to) : choice === NO_JOB ? null : choice
  return { plan, outDebtPortion: plan.outDebtPortion, inDebtPortion: plan.inDebtPortion, splits: transferSplits(l, plan, amount, jobId) }
}
