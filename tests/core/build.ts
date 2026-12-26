import { carriedDebtRepair } from '../../core/src/cards.js'
import type { Account, Assignment, Cents, Job, Ledger, Snapshot, Split, Txn } from '../../core/src/types.js'

/** Whole dollars to cents. */
export const usd = (dollars: number): Cents => Math.round(dollars * 100)

let sequence = 0
const nextId = (prefix: string) => `${prefix}-${++sequence}`

export const account = (id: string, kind: Account['kind'], startBalance: Cents, startCarriedDebt: Cents = 0): Account => ({
  id,
  name: id,
  kind,
  startDate: '2026-01-01',
  startBalance,
  startCarriedDebt,
  apr: null,
})

export const job = (id: string, over: Partial<Job> = {}): Job => ({
  id,
  name: id,
  kind: 'spending',
  target: null,
  dueDate: null,
  repeat: null,
  accountId: null,
  archived: false,
  ...over,
})

export const assign = (fromJobId: string | null, toJobId: string | null, amount: Cents): Assignment => ({
  id: nextId('assignment'),
  fromJobId,
  toJobId,
  amount,
  date: '2026-01-02',
  createdAt: '2026-01-02T12:00:00.000Z',
})

export const txn = (accountId: string, amount: Cents, over: Partial<Txn> = {}): Txn => ({
  id: nextId('txn'),
  accountId,
  date: '2026-01-02',
  amount,
  description: 'Sample',
  merchant: 'Sample',
  confirmed: true,
  counted: true,
  transferId: null,
  debtPortion: 0,
  splits: [{ jobId: null, amount }],
  createdAt: '2026-01-02T12:00:00.000Z',
  ...over,
})

/** A purchase (negative) or refund (positive) that belongs wholly to one job. */
export const jobTxn = (accountId: string, jobId: string | null, amount: Cents, over: Partial<Txn> = {}): Txn =>
  txn(accountId, amount, { splits: [{ jobId, amount }], ...over })

/** Two rows sharing a transferId; money leaves `from` and arrives in `to`. */
export function transfer(
  from: string,
  to: string,
  amount: Cents,
  over: { fromSplits?: Split[]; toDebtPortion?: Cents; fromDebtPortion?: Cents } = {},
): Txn[] {
  const transferId = nextId('transfer')
  return [
    txn(from, -amount, {
      transferId,
      debtPortion: over.fromDebtPortion ?? 0,
      splits: over.fromSplits ?? [{ jobId: null, amount: -amount }],
    }),
    txn(to, amount, { transferId, debtPortion: over.toDebtPortion ?? 0 }),
  ]
}

export const snapshot = (accountId: string, balance: Cents, date: string, createdAt = `${date}T12:00:00.000Z`): Snapshot => ({
  accountId,
  balance,
  date,
  createdAt,
})

export const ledger = (over: Partial<Ledger> = {}): Ledger => ({
  accounts: [],
  snapshots: [],
  txns: [],
  jobs: [],
  assignments: [],
  ...over,
})

export const withTxns = (l: Ledger, ...txns: Txn[]): Ledger => ({ ...l, txns: [...l.txns, ...txns] })
export const withAssignments = (l: Ledger, ...assignments: Assignment[]): Ledger => ({
  ...l,
  assignments: [...l.assignments, ...assignments],
})

/** Applies the carried-debt repair the way the write layer will after any change on a card. */
export function repaired(l: Ledger, cardId: string): Ledger {
  const portions = new Map(carriedDebtRepair(l, cardId).map((r) => [r.txnId, r.debtPortion]))
  return { ...l, txns: l.txns.map((t) => ({ ...t, debtPortion: portions.get(t.id) ?? t.debtPortion })) }
}
