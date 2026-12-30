import type { SupabaseClient } from '@supabase/supabase-js'
import type { Checkin } from '../core/src/checkin.js'
import type { Account, Assignment, Job, Ledger, Snapshot, Split, Txn } from '../core/src/types.js'

/** Asked for per page. The server may send fewer, so only an empty page is the end. */
const PAGE_SIZE = 1000

/** Nothing was loaded. `code` is the database's own error code, never its message, which can quote rows. */
export class LoadError extends Error {
  readonly name = 'LoadError'
  constructor(readonly code: string) {
    super('Could not load your data. Try again.')
  }
}

export type Row = Record<string, any>

/** Every row the caller may see, or every one where `only.column` is `only.is`, or one of them. `key` tells rows apart. */
export async function readAll(
  db: SupabaseClient,
  table: string,
  columns: string,
  only?: { column: string; is: string | string[] },
  key = 'id',
): Promise<Row[]> {
  const rows: Row[] = []
  for (;;) {
    let query = db.from(table).select(columns).order(key).limit(PAGE_SIZE)
    if (only) query = Array.isArray(only.is) ? query.in(only.column, only.is) : query.eq(only.column, only.is)
    const last = rows.at(-1)
    if (last) query = query.gt(key, last[key])
    const { data, error } = await query
    if (error) throw new LoadError(error.code || 'network')
    if (!Array.isArray(data)) throw new LoadError('no_data')
    if (data.length === 0) return rows
    rows.push(...(data as Row[]))
  }
}

export const toAccount = (r: Row): Account => ({
  id: r.id,
  name: r.name,
  kind: r.kind,
  startDate: r.start_date,
  startBalance: r.start_balance,
  startCarriedDebt: r.start_carried_debt,
  apr: r.apr,
  archived: r.archived,
})

const toSnapshot = (r: Row): Snapshot => ({
  accountId: r.account_id,
  date: r.date,
  balance: r.balance,
  createdAt: r.created_at,
})

const toTxn = (r: Row): Txn => ({
  id: r.id,
  accountId: r.account_id,
  date: r.date,
  amount: r.amount,
  description: r.description,
  merchant: r.merchant,
  confirmed: r.confirmed,
  counted: r.counted,
  transferId: r.transfer_id,
  debtPortion: r.debt_portion,
  splits: (r.transaction_splits as Row[]).map((s): Split => ({ jobId: s.job_id, amount: s.amount })),
  createdAt: r.created_at,
  importBatchId: r.import_batch_id,
  adjustment: r.adjustment,
  importedAs: r.imported_as,
})

export const toJob = (r: Row): Job => ({
  id: r.id,
  name: r.name,
  kind: r.kind,
  target: r.target,
  dueDate: r.due_date,
  repeat: r.repeat,
  accountId: r.account_id,
  archived: r.archived,
  paidThrough: r.paid_through,
  paymentsAfter: r.payments_after,
})

export const toAssignment = (r: Row): Assignment => ({
  id: r.id,
  fromJobId: r.from_job_id,
  toJobId: r.to_job_id,
  amount: r.amount,
  date: r.date,
  createdAt: r.created_at,
})

export const toCheckin = (r: Row): Checkin => ({
  id: r.id,
  dueDate: r.due_date,
  startedAt: r.started_at,
  finishedAt: r.finished_at,
  finishedOn: r.finished_on,
  unassignedAtFinish: r.unassigned_at_finish,
  step: r.step,
  said: r.said,
})

/** Whether every transaction has its splits, every transfer both its rows, and nothing points at a missing account or job. */
function isWhole({ accounts, snapshots, txns, jobs, assignments }: Ledger): boolean {
  const accountIds = new Set(accounts.map((a) => a.id))
  const jobIds = new Set(jobs.map((j) => j.id))
  const hasJob = (id: string | null) => id === null || jobIds.has(id)
  const halves = new Map<string, number>()
  for (const { transferId } of txns) if (transferId !== null) halves.set(transferId, (halves.get(transferId) ?? 0) + 1)
  const hasSplits = (t: Txn) => t.splits.reduce((sum, s) => sum + s.amount, 0) === t.amount
  return (
    [...txns, ...snapshots].every((r) => accountIds.has(r.accountId)) &&
    jobs.every((j) => j.accountId === null || accountIds.has(j.accountId)) &&
    txns.every((t) => t.splits.every((s) => hasJob(s.jobId))) &&
    assignments.every((a) => hasJob(a.fromJobId) && hasJob(a.toJobId)) &&
    txns.every((t) => (t.transferId !== null && t.amount > 0 ? t.splits.length === 0 : t.splits.length > 0 && hasSplits(t))) &&
    [...halves.values()].every((count) => count === 2)
  )
}

/** Until the last migration (0015) an AI can still have `edit`, from before it could only suggest. This version takes it for that. */
export const accessNow = <T>(stored: T): T | 'suggest' => (stored === 'edit' ? 'suggest' : stored)

/** What this caller may do, or null for nothing. */
export async function loadAccess(db: SupabaseClient): Promise<'person' | 'suggest' | 'read' | null> {
  const { data, error } = await db.rpc('my_access')
  if (error) throw new LoadError(error.code || 'network')
  const access = accessNow(data)
  return access === 'person' || access === 'suggest' || access === 'read' ? access : null
}

/** Without access every table looks empty, so an empty answer means nothing until this has passed. */
export async function requireAccess(db: SupabaseClient): Promise<void> {
  if ((await loadAccess(db)) === null) throw new LoadError('no_access')
}

/**
 * Everything the money rules need, archived accounts and jobs included. All of it or an error: a
 * ledger with rows missing would show wrong figures. Transactions come first and what they point at
 * last, so something added meanwhile can't leave a row pointing at nothing. Access is checked again at
 * the end, because it can stop part way.
 */
export async function loadLedger(db: SupabaseClient): Promise<Ledger> {
  await requireAccess(db)
  const txns = await readAll(
    db,
    'transactions',
    'id,account_id,date,amount,description,merchant,confirmed,counted,transfer_id,debt_portion,created_at,import_batch_id,adjustment,imported_as,' +
      'transaction_splits(job_id,amount)',
  )
  const assignments = await readAll(db, 'assignments', 'id,from_job_id,to_job_id,amount,date,created_at')
  const snapshots = await readAll(db, 'balance_snapshots', 'id,account_id,date,balance,created_at')
  const jobs = await readAll(db, 'jobs', 'id,name,kind,target,due_date,repeat,account_id,archived,paid_through,payments_after')
  const accounts = await readAll(
    db,
    'accounts',
    'id,name,kind,start_date,start_balance,start_carried_debt,apr,archived',
  )
  await requireAccess(db)
  const ledger: Ledger = {
    accounts: accounts.map(toAccount),
    snapshots: snapshots.map(toSnapshot),
    txns: txns.map(toTxn),
    jobs: jobs.map(toJob),
    assignments: assignments.map(toAssignment),
  }
  // A transfer or edit saved between two pages can arrive half done.
  if (!isWhole(ledger)) throw new LoadError('changed_while_loading')
  return ledger
}
