import { jobAvailable } from './ledger.js'
import { billStatus } from './shortfall.js'
import type { Cents, Ledger, Split, Txn } from './types.js'

/** What one change to the ledger does elsewhere, for telling the person before or after it. */
export interface Effects {
  /** Bills whose next due date is different. Null is a one-off that is paid. */
  bills: { jobId: string; from: string | null; to: string | null }[]
  /** Jobs below zero, by more than they were. */
  overspent: { jobId: string; by: Cents }[]
  /** Archived jobs that got money, with all that they hold then. It is out of sight there. */
  archived: { jobId: string; holds: Cents }[]
}

export function effects(before: Ledger, after: Ledger): Effects {
  const found: Effects = { bills: [], overspent: [], archived: [] }
  for (const job of after.jobs) {
    const was = before.jobs.find((j) => j.id === job.id)
    if (!was) continue
    const [had, available] = [jobAvailable(before, job.id), jobAvailable(after, job.id)]
    if (job.archived) {
      if (available > 0 && available > had) found.archived.push({ jobId: job.id, holds: available })
      continue
    }
    if (available < 0 && available < had) found.overspent.push({ jobId: job.id, by: -available })
    if (job.kind !== 'bill') continue
    const [from, to] = [billStatus(was, before).nextDue, billStatus(job, after).nextDue]
    if (from !== to) found.bills.push({ jobId: job.id, from, to })
  }
  return found
}

type Change = Partial<Pick<Txn, 'date' | 'amount' | 'counted' | 'splits' | 'debtPortion' | 'confirmed'>>

/** Whether a row counts, by the database's rule: after the account's first day always, on it only if the person says so. */
function counted(l: Ledger, { accountId, date }: { accountId: string; date: string }, wanted: boolean): boolean {
  const { startDate } = l.accounts.find((a) => a.id === accountId)!
  return date === startDate ? wanted : date > startDate
}

/** The ledger with a row changed. */
export const withEdit = (l: Ledger, id: string, change: Change): Ledger => ({
  ...l,
  txns: l.txns.map((t) => {
    if (t.id !== id) return t
    const now = { ...t, ...change }
    return { ...now, counted: counted(l, now, change.counted ?? t.counted) }
  }),
})

type NewRow = Pick<Txn, 'accountId' | 'date' | 'amount'> & Partial<Pick<Txn, 'id' | 'description' | 'merchant' | 'confirmed'>> & { counted?: boolean; splits?: Split[]; debtPortion?: Cents; transferId?: string }

/** The ledger with rows added. */
export const withNew = (l: Ledger, ...rows: NewRow[]): Ledger => ({
  ...l,
  txns: [
    ...l.txns,
    ...rows.map((r, i): Txn => ({
      id: `new-${i}`, description: '', merchant: '', confirmed: true, transferId: null, debtPortion: 0, createdAt: '9999-01-01T00:00:00Z',
      importBatchId: null, adjustment: false, importedAs: null, splits: [{ jobId: null, amount: r.amount }], ...r, counted: counted(l, r, r.counted ?? false),
    })),
  ],
})

export const withoutTxns = (l: Ledger, ids: string[]): Ledger => ({ ...l, txns: l.txns.filter((t) => !ids.includes(t.id)) })

export const rowsOfImport = (l: Ledger, batchId: string): Txn[] => l.txns.filter((t) => t.importBatchId === batchId)

/** The ledger with an import undone. The other half of a transfer stays, as an ordinary row with no job. */
export function withoutImport(l: Ledger, batchId: string): Ledger {
  const transfers = new Set(rowsOfImport(l, batchId).flatMap((t) => t.transferId ?? []))
  return {
    ...l,
    txns: l.txns
      .filter((t) => t.importBatchId !== batchId)
      .map((t) =>
        t.transferId !== null && transfers.has(t.transferId)
          ? { ...t, transferId: null, debtPortion: 0, confirmed: false, splits: [{ jobId: null, amount: t.amount }] }
          : t,
      ),
  }
}
