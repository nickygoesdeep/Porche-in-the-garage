import type { SupabaseClient } from '@supabase/supabase-js'
import type { Checkin } from '../core/src/checkin.js'
import type { CsvMap, DraftTxn } from '../core/src/csv.js'
import type { Promise_ } from '../core/src/promises.js'
import { editBill } from '../core/src/editBill.js'
import { billStatus, dueDateAfter } from '../core/src/shortfall.js'
import type { Assignment, Cents, Job, Split, Txn } from '../core/src/types.js'
import { loadLedger, toAssignment, toCheckin, toJob } from './loadLedger.js'

const MESSAGES = {
  not_allowed: "This connection isn't allowed to do that.",
  not_found: "That couldn't be found. It may have been deleted.",
  not_enough_money: "There isn't enough money for that.",
  splits_do_not_match: "The parts don't add up to the transaction.",
  too_many_splits: 'A transaction can have at most 100 parts.',
  job_not_allowed: "That transaction can't be taken from that job.",
  invalid_transfer: 'A transfer needs two accounts and the same amount out and in.',
  invalid_debt_part: "The part paid off the old balance isn't right for that transaction.",
  archived: 'That account is archived.',
  balance_not_zero: 'An archived account must have a balance of zero.',
  key_reused: 'That was already saved with different details.',
  figures_changed: 'The figures have changed since you last saw them, so nothing was done. Check them, then try again.',
  changed_since: 'Something has changed since, so nothing was done.',
  in_use: "It's in use by something else, so nothing was done.",
  too_soon: 'That promise is less than four days old.',
  promise_open: 'There is already a promise for this week.',
  already_settled: 'That promise already has its result.',
  already_finished: 'That check-in is already finished.',
  cannot_undo: "That can't be undone automatically, so nothing was done.",
  already_undone: 'That was already undone.',
  duplicate: 'That already exists.',
  already_answered: "You've already answered that one, here or on another device. Nothing was added.",
  too_many: 'There are too many suggestions waiting. Decide on some first.',
  already_decided: 'That was already decided, here or on another device.',
  invalid: "Some of those details aren't valid.",
  cancelled: 'Nothing was saved. Check the figures, then save it again.',
  partly_saved: "Only part of that was saved. What's left is still here.",
  unconfirmed: "We couldn't confirm that was saved. What you see now is up to date, so check it before trying again.",
  failed: "That couldn't be saved. Try again.",
} as const

export type WriteErrorCode = keyof typeof MESSAGES

/** Why the rest wasn't saved, where the usual words would be untrue once part of it was. */
const REST: Partial<Record<WriteErrorCode, string>> = {
  not_found: "Something in the rest couldn't be found. It may have been deleted.",
  figures_changed: 'Then the figures changed. Check them, then try again.',
  changed_since: "Something in the rest has changed. What's left is still here, so check it before trying again.",
  unconfirmed: "We couldn't confirm the rest. What you see now is up to date, so check it before trying again.",
  cancelled: "What's left is still here.",
  failed: "What's left is still here.",
}

/**
 * Why a write was refused, in words a screen can show. `dbCode` is the database's error code. The
 * database's own message is never kept: it can quote amounts and descriptions.
 */
export class WriteError extends Error {
  readonly name = 'WriteError'
  constructor(
    readonly code: WriteErrorCode,
    readonly dbCode: string | null = null,
    /** Set when earlier parts of the same save went through: why the rest did not. */
    readonly rest: string | null = null,
  ) {
    // When nothing came back about the rest, it may have been saved too.
    super(rest === null ? MESSAGES[code] : `${code === 'unconfirmed' ? 'The first part was saved.' : 'Only part of that was saved.'} ${rest}`)
  }

  /** The same failure, when something before it in the same save was saved. */
  afterOthers(): WriteError {
    if (this.code === 'partly_saved') return this
    return new WriteError(this.code, this.dbCode, REST[this.code] ?? MESSAGES[this.code])
  }
}

export function toWriteError({ code, message }: { code?: string; message?: string }): WriteError {
  const known = (code === 'P0001' && message && Object.hasOwn(MESSAGES, message) ? message : null) as WriteErrorCode | null
  const kind = code?.slice(0, 2)
  const byCode: WriteErrorCode =
    code === '42501' ? 'not_allowed'
    : code === '23503' ? 'in_use'
    : code === '23505' ? 'duplicate'
    : kind === '22' || kind === '23' ? 'invalid'
    : 'failed'
  return new WriteError(known ?? byCode, code || null)
}

export async function call<T>(db: SupabaseClient, name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(name, args)
  if (error) throw toWriteError(error)
  return data as T
}

const toSplitRows = (splits: Split[]) => splits.map((s) => ({ job_id: s.jobId, amount: s.amount }))

export interface NewAssignment {
  fromJobId: string | null
  toJobId: string | null
  amount: Cents
  date: string
  key: string
  /**
   * What each end held when this was decided: `availableIn` in core. If either is different by now, it is
   * refused with `figures_changed`. Give it whenever the choice came from figures someone was looking at.
   */
  seen?: { from: Cents; to: Cents }
}

/** Moves money between jobs; null is "no job yet". The same `key` again returns the first result. */
export async function assignMoney(db: SupabaseClient, a: NewAssignment): Promise<Assignment> {
  const row = await call<Record<string, unknown>>(db, 'assign_money', {
    p_from_job_id: a.fromJobId,
    p_to_job_id: a.toJobId,
    p_amount: a.amount,
    p_date: a.date,
    p_key: a.key,
    ...(a.seen && { p_from_available: a.seen.from, p_to_available: a.seen.to }),
  })
  return toAssignment(row)
}

/** `counted` matters only on the account's start date. Without `splits` the row has no job yet. */
export interface NewTxn {
  accountId: string
  date: string
  amount: Cents
  description: string
  merchant: string
  confirmed?: boolean
  counted?: boolean
  debtPortion?: Cents
  splits?: Split[]
}

/** Adds ordinary transactions, all or none, and returns their ids in order. */
export function addTxns(db: SupabaseClient, rows: NewTxn[], key: string): Promise<string[]> {
  const p_rows = rows.map((r) => ({
    account_id: r.accountId,
    date: r.date,
    amount: r.amount,
    description: r.description,
    merchant: r.merchant,
    ...(r.confirmed !== undefined && { confirmed: r.confirmed }),
    ...(r.counted !== undefined && { counted: r.counted }),
    ...(r.debtPortion !== undefined && { debt_portion: r.debtPortion }),
    ...(r.splits && { splits: toSplitRows(r.splits) }),
  }))
  return call(db, 'add_transactions', { p_rows, p_key: key })
}

/**
 * Makes an everyday account or card hold `balance`. The database works out the difference, so it can't be
 * wrong because this device was behind. Returns the difference, 0 when there was nothing to change.
 */
export function correctBalance(
  db: SupabaseClient,
  a: { accountId: string; balance: Cents; date: string; key: string },
): Promise<Cents> {
  return call(db, 'correct_balance', { p_account_id: a.accountId, p_balance: a.balance, p_date: a.date, p_key: a.key })
}

/** A row as it was when the person decided what to do with it. If it is different by now, that is refused with `changed_since`. */
const toSeen = (t: Txn) => ({
  id: t.id,
  date: t.date,
  amount: t.amount,
  description: t.description,
  merchant: t.merchant,
  confirmed: t.confirmed,
  counted: t.counted,
  debt_portion: t.debtPortion,
  transfer_id: t.transferId,
  splits: toSplitRows(t.splits),
})

export type TxnPatch = Partial<Omit<NewTxn, 'accountId'>>

/** Changes the given fields in one go. A new amount needs new splits with it. Give `seen` whenever someone was looking at the row. */
export async function updateTxn(db: SupabaseClient, id: string, patch: TxnPatch, seen?: Txn): Promise<void> {
  const { splits, debtPortion, ...rest } = patch
  const p_patch = {
    ...rest,
    ...(debtPortion !== undefined && { debt_portion: debtPortion }),
    ...(splits && { splits: toSplitRows(splits) }),
  }
  await call(db, 'update_transaction', { p_id: id, p_patch, ...(seen && { p_seen: [toSeen(seen)] }) })
}

/** Deletes an ordinary row, if it is still as it was seen. */
export async function deleteTxn(db: SupabaseClient, seen: Txn): Promise<void> {
  await call(db, 'delete_transaction', { p_seen: toSeen(seen) })
}

export interface GivenJobs {
  txn: Txn
  splits: Split[]
  debtPortion?: Cents
}

/** Gives rows their jobs and marks them confirmed: all of them, or none if any is no longer as it was seen. */
export async function giveJobs(db: SupabaseClient, rows: GivenJobs[]): Promise<void> {
  await call(db, 'give_jobs', {
    p_rows: rows.map((r) => ({ id: r.txn.id, splits: toSplitRows(r.splits), debt_portion: r.debtPortion ?? null })),
    p_seen: rows.map((r) => toSeen(r.txn)),
  })
}

/**
 * Gives rows their jobs for the person to look over, so none of them is confirmed after it: all of them, or none if
 * any is no longer as it was seen. At most 100.
 */
export async function proposeJobs(db: SupabaseClient, rows: Omit<GivenJobs, 'debtPortion'>[]): Promise<void> {
  await call(db, 'propose_jobs', {
    p_rows: rows.map((r) => ({ id: r.txn.id, splits: toSplitRows(r.splits) })),
    p_seen: rows.map((r) => toSeen(r.txn)),
  })
}

/** Gives a transaction its jobs. `confirmed` is left alone unless given. */
export async function saveSplits(
  db: SupabaseClient,
  a: { txnId: string; splits: Split[]; confirmed?: boolean },
): Promise<void> {
  await call(db, 'save_splits', {
    p_transaction_id: a.txnId,
    p_splits: toSplitRows(a.splits),
    p_confirmed: a.confirmed ?? null,
  })
}

/**
 * The debt portions are for cards: positive on the card being paid, negative on a card taking debt on.
 * `splits` belong to the money-out row and are negative; without them it has no job.
 */
interface TransferParts {
  outDebtPortion?: Cents
  inDebtPortion?: Cents
  splits?: Split[]
}
export interface NewTransfer extends TransferParts {
  fromAccountId: string
  toAccountId: string
  amount: Cents
  date: string
  description: string
  /** Matters only on the day either account starts. */
  counted?: boolean
  key: string
}
/** Two transactions already there, such as a payment imported from both banks. */
export interface LinkedTransfer extends TransferParts {
  outTxnId: string
  inTxnId: string
  seen?: [Txn, Txn]
}

/** Records a new transfer, or joins two existing rows into one. Returns the transfer's id. */
export function saveTransfer(db: SupabaseClient, t: NewTransfer | LinkedTransfer): Promise<string> {
  const outDebt = t.outDebtPortion ?? 0
  const inDebt = t.inDebtPortion ?? 0
  const p_splits = t.splits ? toSplitRows(t.splits) : null
  if ('outTxnId' in t) {
    return call(db, 'link_transfer', {
      p_out_id: t.outTxnId,
      p_in_id: t.inTxnId,
      p_out_debt_portion: outDebt,
      p_in_debt_portion: inDebt,
      p_splits,
      ...(t.seen && { p_seen: t.seen.map(toSeen) }),
    })
  }
  return call(db, 'create_transfer', {
    p_from_account_id: t.fromAccountId,
    p_to_account_id: t.toAccountId,
    p_amount: t.amount,
    p_date: t.date,
    p_description: t.description,
    p_from_debt_portion: outDebt,
    p_to_debt_portion: inDebt,
    p_splits,
    p_key: t.key,
    ...(t.counted !== undefined && { p_counted: t.counted }),
  })
}

/** What changes on both rows of a transfer. `amount` is positive. A new amount needs new splits and debt portions with it. */
export type TransferPatch = Partial<Pick<NewTransfer, 'amount' | 'date' | 'description'>> & TransferParts & {
  /** Whether each side counts. Matters only on the day its account starts. */
  outCounted?: boolean
  inCounted?: boolean
}

/** Changes both rows of a transfer together, if both are still as they were seen. */
export async function updateTransfer(db: SupabaseClient, seen: [Txn, Txn], patch: TransferPatch): Promise<void> {
  const { outDebtPortion, inDebtPortion, outCounted, inCounted, splits, ...rest } = patch
  await call(db, 'update_transfer', {
    p_transfer_id: seen[0].transferId,
    p_patch: {
      ...rest,
      ...(outCounted !== undefined && { out_counted: outCounted }),
      ...(inCounted !== undefined && { in_counted: inCounted }),
      ...(outDebtPortion !== undefined && { out_debt_portion: outDebtPortion }),
      ...(inDebtPortion !== undefined && { in_debt_portion: inDebtPortion }),
      ...(splits && { splits: toSplitRows(splits) }),
    },
    p_seen: seen.map(toSeen),
  })
}

/** Deletes both rows of a transfer, or with `keepRows` turns them back into two ordinary transactions. */
export async function removeTransfer(
  db: SupabaseClient,
  transferId: string,
  a: { keepRows: boolean; seen?: [Txn, Txn] },
): Promise<void> {
  await call(db, 'remove_transfer', {
    p_transfer_id: transferId,
    p_keep_rows: a.keepRows,
    ...(a.seen && { p_seen: a.seen.map(toSeen) }),
  })
}

/** Adds the rows not already there, all or none, and remembers the column map on the account. The same `key` again returns the first import. */
export async function importTxns(
  db: SupabaseClient,
  accountId: string,
  rows: DraftTxn[],
  map: CsvMap,
  key: string,
): Promise<{ batchId: string; added: number }> {
  const result = await call<{ batch_id: string; added: number }>(db, 'import_transactions', {
    p_account_id: accountId,
    p_rows: rows,
    p_map: map,
    p_key: key,
  })
  return { batchId: result.batch_id, added: result.added }
}

/**
 * Removes everything one import added. `seen` is its rows as they were on screen when the person said so: if any
 * was changed, added or removed since, it is refused with `figures_changed`.
 */
export async function undoImport(db: SupabaseClient, batchId: string, seen?: Txn[]): Promise<void> {
  await call(db, 'undo_import', { p_batch_id: batchId, ...(seen && { p_seen: seen.map(toSeen) }) })
}

export interface FinishCheckin {
  dueDate: string
  finishedOn: string
  /**
   * How the open promise ended. `decidedBy: 'user'` is the user's own answer; `actual` stays the app's number. `mark` is
   * `loadMark` from before the ledger it was worked out from was loaded: if that has changed, all of it is refused with
   * `figures_changed`.
   */
  settled: {
    promiseId: string
    result: 'kept' | 'missed'
    actual: Cents | null
    decidedBy: 'app' | 'user'
    mark: string
  } | null
  /** `payTold` is what the screen says must be paid. If that has changed, all of it is refused with `figures_changed`. */
  next: Pick<Promise_, 'kind' | 'targetId' | 'amount' | 'text' | 'payTold'> | null
  key: string
}

/** Finishes a check-in, settles the last promise and saves the next one, together. */
export async function finishCheckin(db: SupabaseClient, c: FinishCheckin): Promise<Checkin> {
  const { settled, next } = c
  const row = await call<Record<string, any>>(db, 'finish_checkin', {
    p_due_date: c.dueDate,
    p_finished_on: c.finishedOn,
    p_settled: settled && {
      promise_id: settled.promiseId,
      result: settled.result,
      actual: settled.actual,
      decided_by: settled.decidedBy,
      mark: settled.mark,
    },
    p_next: next && {
      kind: next.kind,
      account_id: next.kind === 'pay_debt' ? next.targetId : null,
      job_id: next.kind === 'pay_debt' ? null : next.targetId,
      amount: next.amount,
      text: next.text,
      pay_told: next.payTold,
    },
    p_key: c.key,
  })
  return toCheckin(row)
}

/** Undoes everything one AI call wrote, or throws and changes nothing. */
export async function undoAgentAction(db: SupabaseClient, callId: string): Promise<void> {
  await call(db, 'undo_agent_action', { p_call_id: callId })
}

export type JobPatch = Partial<Pick<Job, 'name' | 'target' | 'dueDate' | 'repeat' | 'archived'>>

/** What a bill's schedule was worked out from. */
const BILL_FIELDS = ['target', 'dueDate', 'repeat', 'paidThrough', 'paymentsAfter'] as const
/** All that can ever change about a job. */
const JOB_FIELDS = [...BILL_FIELDS, 'name', 'archived'] as const

const toJobRow = ({ dueDate, paidThrough, paymentsAfter, ...rest }: Partial<Job>) => ({
  ...rest,
  ...(dueDate !== undefined && { due_date: dueDate }),
  ...(paidThrough !== undefined && { paid_through: paidThrough }),
  ...(paymentsAfter !== undefined && { payments_after: paymentsAfter }),
})

/**
 * Changes a job. `from` is the job that the change was worked out from: if any of `fields` is different by the
 * time this arrives, it is refused with `figures_changed`.
 */
async function writeJob(
  db: SupabaseClient, id: string, patch: Partial<Job>, from?: Job, fields: readonly (keyof Job)[] = BILL_FIELDS,
): Promise<Job> {
  const seen = from && toJobRow(Object.fromEntries(fields.map((field) => [field, from[field]])))
  return toJob(await call(db, 'update_job', { p_id: id, p_patch: toJobRow(patch), ...(seen && { p_seen: seen }) }))
}

const isSameJob = (a: Job, b: Job, fields: readonly (keyof Job)[]): boolean => fields.every((field) => a[field] === b[field])

async function findJob(db: SupabaseClient, jobId: string) {
  const ledger = await loadLedger(db)
  const job = ledger.jobs.find((j) => j.id === jobId)
  if (!job) throw new WriteError('not_found')
  return { job, ledger }
}

/**
 * Changes a job. For a bill, `dueDate` is its next due date; `editBill` says what else has to change with it.
 * `nextDue` is the next due date on screen: a new schedule decided from one that is no longer true is refused
 * with `figures_changed`. So is any change to a bill that another one overtakes, and with `seen`, the job as it was when
 * this was decided, any change at all.
 */
export async function updateJob(
  db: SupabaseClient,
  jobId: string,
  patch: JobPatch,
  { today, nextDue, seen }: { today: string; nextDue?: string | null; seen?: Job },
): Promise<Job> {
  const { job, ledger } = await findJob(db, jobId)
  if (seen && !isSameJob(seen, job, JOB_FIELDS)) throw new WriteError('figures_changed')
  if (job.kind !== 'bill') return writeJob(db, jobId, patch, seen, JOB_FIELDS)
  const { target, dueDate, repeat, ...rest } = patch
  const bill = editBill(job, ledger, { target, dueDate, repeat }, today)
  if (nextDue !== undefined && bill.dueDate !== undefined && billStatus(job, ledger).nextDue !== nextDue) {
    throw new WriteError('figures_changed')
  }
  const changes = { ...rest, ...bill }
  if (Object.keys(changes).length === 0) return job
  if (seen) return writeJob(db, jobId, changes, seen, JOB_FIELDS)
  return writeJob(db, jobId, changes, Object.keys(bill).length > 0 ? job : undefined)
}

/** Archives a job, only while it holds `available`, the amount on screen. Otherwise refused with `figures_changed`. */
export async function archiveJob(db: SupabaseClient, jobId: string, available: Cents): Promise<void> {
  await call(db, 'archive_job', { p_job_id: jobId, p_available: available })
}

/** Marks a bill paid up to and including `dueDate`. Doing it twice changes nothing more. */
export async function markBillPaid(db: SupabaseClient, jobId: string, dueDate: string): Promise<Job> {
  const { job } = await findJob(db, jobId)
  if (job.kind !== 'bill') throw new WriteError('invalid')
  if (job.paidThrough !== null && job.paidThrough >= dueDate) return job
  return writeJob(db, jobId, { paidThrough: dueDate }, job)
}

/** Takes that back for `dueDate` and later ones. A date that payments cover still counts as paid. */
export async function markBillUnpaid(db: SupabaseClient, jobId: string, dueDate: string): Promise<Job> {
  const { job } = await findJob(db, jobId)
  if (job.kind !== 'bill') throw new WriteError('invalid')
  if (job.paidThrough === null || job.paidThrough < dueDate) return job
  let before: string | null = null
  if (job.dueDate !== null && job.repeat !== null) {
    for (let cycle = 0, due = job.dueDate; due < dueDate; due = dueDateAfter(job.dueDate, job.repeat, ++cycle)) before = due
  }
  return writeJob(db, jobId, { paidThrough: before }, job)
}
