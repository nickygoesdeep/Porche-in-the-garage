import { isTracked } from '../../../core/src/ledger.js'
import { FIRST_DATE } from '../../../core/src/limits.js'
import { formatCents } from '../../../core/src/money.js'
import { cardCreditPart } from '../../../core/src/transfers.js'
import type { Cents, Ledger, Split, Txn } from '../../../core/src/types.js'
import type { NewTxn } from '../../../data/writes.js'
import { NO_JOB } from './activityList.js'
import { moneyText, readMoney } from './typedMoney.js'

/** One job's part. `choice` is a job's id, `NO_JOB`, or empty until they choose. With only one, it takes the whole amount. */
export interface Part {
  choice: string
  amount: string
}

export interface TxnFields {
  accountId: string
  direction: 'out' | 'in'
  name: string
  amount: string
  date: string
  /** On an account's first day: it was in the starting balance already. */
  inStart: boolean
  parts: Part[]
}

export interface TxnErrors {
  accountId?: string
  name?: string
  amount?: string
  date?: string
  parts?: (string | undefined)[]
  partAmounts?: (string | undefined)[]
  /** The parts don't add up. */
  total?: string
}

export const CHOOSE_JOB = 'Choose a job, or "No job yet".'

export const emptyTxnFields = (accountId: string, today: string): TxnFields => ({
  accountId, direction: 'out', name: '', amount: '', date: today, inStart: false, parts: [{ choice: '', amount: '' }],
})

/** Why a date can't be used, or undefined. One a row already has is never refused. */
export const dateProblem = (date: string, today: string, already?: string): string | undefined =>
  date === '' ? 'Choose a date.'
  : date > today && date !== already ? "That's in the future. Choose today or earlier."
  : date < FIRST_DATE ? 'Choose a date after 1900.'
  : undefined

/** What the date and account make of a row, before anything else about it is known. */
export function placeOf(l: Ledger, { accountId, date, inStart }: Pick<TxnFields, 'accountId' | 'date' | 'inStart'>) {
  const account = l.accounts.find((a) => a.id === accountId)
  const isFirstDay = account?.startDate === date
  const counted = account !== undefined && (isFirstDay ? !inStart : date > account.startDate)
  return { account, isFirstDay, isHistory: account !== undefined && date !== '' && date < account.startDate, counted, hasJobs: counted && !isTracked(account.kind) }
}

/** The part of a refund that comes off a card's old balance, and what is left for jobs. */
export function creditOf(l: Ledger, f: TxnFields, cents: Cents, txn?: Txn): { debtPortion: Cents; forJobs: Cents } {
  const { counted, account } = placeOf(l, f)
  const amount = f.direction === 'out' ? -cents : cents
  const isSame = txn?.confirmed && txn.amount === amount && txn.date === f.date && txn.counted === counted
  const debtPortion = isSame
    ? txn.debtPortion
    : account && f.date !== '' ? cardCreditPart(l, { accountId: account.id, amount, date: f.date }, { without: txn ? [txn.id] : [], countsOnStart: counted }) : 0
  return { debtPortion, forJobs: cents - debtPortion }
}

/** How much of the amount the parts leave over. Negative when they are more. Null until the amount can be read. */
export function partsLeft(l: Ledger, f: TxnFields, txn?: Txn): Cents | null {
  const whole = readMoney(f.amount)
  if ('problem' in whole) return null
  return f.parts.reduce((left, p) => {
    const part = readMoney(p.amount)
    return left - ('cents' in part ? part.cents : 0)
  }, creditOf(l, f, whole.cents, txn).forJobs)
}

export const leftWords = (left: Cents): string =>
  left > 0 ? `${formatCents(left)} still needs a place.` : `That's ${formatCents(-left)} more than the whole amount.`

/** `txn` is the row being changed, if it isn't a new one. */
export function readTxnFields(l: Ledger, f: TxnFields, today: string, txn?: Txn): { value: NewTxn } | { errors: TxnErrors } {
  const errors: TxnErrors = {}
  const name = f.name.trim()
  if (name === '') errors.name = 'Say who it was with.'
  const whole = readMoney(f.amount)
  const cents = 'cents' in whole ? whole.cents : 0
  if ('problem' in whole) errors.amount = whole.problem
  else if (cents === 0) errors.amount = 'Type an amount above $0.'
  const date = dateProblem(f.date, today, txn?.date)
  if (date) errors.date = date
  const { account, counted, hasJobs } = placeOf(l, f)
  if (!account) errors.accountId = 'Choose an account.'

  const sign = f.direction === 'out' ? -1 : 1
  const { debtPortion, forJobs } = creditOf(l, f, cents, txn)
  let splits: Split[] = [{ jobId: null, amount: sign * cents }]
  // With nothing left for jobs the form doesn't ask about them, so there is nothing to put right either.
  if (hasJobs && (forJobs > 0 || cents === 0)) {
    const isSplit = f.parts.length > 1
    const amounts = f.parts.map((p) => (isSplit ? readMoney(p.amount) : { cents: forJobs }))
    const choices = f.parts.map((p, i) => {
      if (p.choice === '') return CHOOSE_JOB
      return f.parts.findIndex((other) => other.choice === p.choice) < i ? 'That job is already in the list.' : undefined
    })
    if (choices.some(Boolean)) errors.parts = choices
    const partAmounts = amounts.map((a) => ('problem' in a ? a.problem : isSplit && a.cents === 0 ? 'Type an amount above $0.' : undefined))
    if (partAmounts.some(Boolean)) errors.partAmounts = partAmounts
    const left = partsLeft(l, f, txn)
    if (isSplit && !errors.amount && !errors.partAmounts && left !== null && left !== 0) errors.total = leftWords(left)
    splits = toSplits(f.parts.map((p, i) => ({ jobId: p.choice === NO_JOB ? null : p.choice, amount: 'cents' in amounts[i]! ? amounts[i].cents : 0 })), debtPortion, sign)
  }
  if (Object.keys(errors).length > 0) return { errors }
  // The bank's own words stay as they came. What someone typed is both.
  const keepsWords = txn !== undefined && (txn.importBatchId !== null || txn.description !== txn.merchant)
  return {
    value: {
      accountId: f.accountId, date: f.date, amount: sign * cents, description: keepsWords ? txn.description : name, merchant: name,
      confirmed: true, counted, debtPortion, splits,
    },
  }
}

/** Parts as the database keeps them: what comes off an old balance has no job, and nothing is listed at zero. */
export function toSplits(parts: { jobId: string | null; amount: Cents }[], debtPortion: Cents, sign: 1 | -1): Split[] {
  const withJobs = parts.filter((p) => p.jobId !== null && p.amount !== 0)
  const rest = parts.filter((p) => p.jobId === null).reduce((sum, p) => sum + p.amount, debtPortion)
  return [...withJobs, ...(rest !== 0 || withJobs.length === 0 ? [{ jobId: null, amount: rest }] : [])].map((p) => ({ ...p, amount: sign * p.amount }))
}

/** The form filled in with a row as it is. */
export function fieldsOfTxn(l: Ledger, t: Txn): TxnFields {
  const parts = t.splits
    .map((s) => ({ choice: s.jobId ?? NO_JOB, cents: Math.abs(s.amount) - (s.jobId === null ? t.debtPortion : 0) }))
    .filter((p) => p.cents > 0)
  return {
    accountId: t.accountId,
    direction: t.amount < 0 ? 'out' : 'in',
    name: t.merchant,
    amount: moneyText(t.amount),
    date: t.date,
    inStart: !t.counted && placeOf(l, { accountId: t.accountId, date: t.date, inStart: false }).isFirstDay,
    parts: parts.length > 1 ? parts.map((p) => ({ choice: p.choice, amount: moneyText(p.cents) })) : [{ choice: parts[0]?.choice ?? NO_JOB, amount: '' }],
  }
}
