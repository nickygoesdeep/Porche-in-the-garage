import { workOut, type Change } from '../../../core/src/aiSuggestions.js'
import { placeOf } from '../../../core/src/activity.js'
import { NO_JOB } from '../../../core/src/activityList.js'
import type { Ledger } from '../../../core/src/types.js'
import { changesTo, fieldsOfJob, readJobFields, type JobErrors, type JobFields } from './jobFields.js'
import { CHOOSE_JOB, fieldsOfTxn, jobStillThere, readTxnFields, type TxnErrors, type TxnFields } from './txnFields.js'
import { moneyText, readMoney } from './typedMoney.js'

/** What the form holds for one suggested change. */
export type PartFields =
  | { kind: 'job'; now: JobFields }
  | { kind: 'txn'; now: TxnFields }
  /** `from` and `to` are a job's id, or `NO_JOB` for the free money. */
  | { kind: 'move'; now: { from: string; to: string; amount: string } }
  | { kind: 'promise'; now: { amount: string; text: string } }

export interface PartErrors extends JobErrors, TxnErrors {
  from?: string
  to?: string
  text?: string
  /** What it is about was deleted meanwhile. */
  gone?: string
}

export const GONE = 'What this is about has gone, so there is nothing to change.'

const jobIdOf = (choice: string) => (choice === NO_JOB ? null : choice)
/** The interest rate is kept on the card or loan, so no suggestion about a job has one. Without an account the form doesn't ask. */
const withoutRate = (f: JobFields): JobFields => ({ ...f, accountId: null, rate: '' })

/**
 * The ledger a change to a job is made on: with that suggestion's own new job, and as its earlier changes leave the job.
 * For any other change it is the ledger there is.
 */
export function ledgerFor(c: Change, all: Change[], l: Ledger, ctx: Parameters<typeof workOut>[2]): Ledger {
  if (c.type !== 'change_job') return l
  const before = all.slice(0, all.indexOf(c)).filter((b) => b.type === 'change_job')
  return workOut([...all.filter((a) => a.type === 'add_job'), ...before], l, ctx).after
}

/** The form filled in with a change. Null when what it is about has gone, so there is nothing to fill in. */
export function fieldsFor(c: Change, l: Ledger, today: string): PartFields | null {
  switch (c.type) {
    case 'add_job': {
      const { name, kind, target, dueDate } = c
      const repeat = c.repeat ?? (kind === 'bill' ? 'once' : 'monthly')
      return { kind: 'job', now: { name, kind, amount: target === null ? '' : moneyText(target), due: dueDate ?? '', repeat, accountId: null, rate: '' } }
    }
    case 'change_job': {
      const job = l.jobs.find((j) => j.id === c.jobId)
      if (!job) return null
      const { name, target, dueDate, repeat } = c.patch
      const now = withoutRate(fieldsOfJob(job, l))
      if (name !== undefined) now.name = name
      if (target !== undefined) now.amount = target === null ? '' : moneyText(target)
      if (dueDate !== undefined) now.due = dueDate ?? ''
      if (repeat !== undefined) now.repeat = repeat ?? 'once'
      return { kind: 'job', now }
    }
    case 'add_transaction':
      return {
        kind: 'txn',
        now: {
          accountId: c.accountId, direction: c.amount < 0 ? 'out' : 'in', name: c.description, amount: moneyText(c.amount), date: c.date,
          inStart: c.inStart ?? false, parts: [{ choice: c.jobId ?? NO_JOB, amount: '' }],
        },
      }
    case 'give_jobs': {
      const txn = l.txns.find((t) => t.id === c.txnId)
      return txn ? { kind: 'txn', now: fieldsOfTxn(l, { ...txn, splits: c.splits }) } : null
    }
    case 'move':
      return { kind: 'move', now: { from: c.fromJobId ?? NO_JOB, to: c.toJobId ?? NO_JOB, amount: moneyText(c.amount) } }
    case 'promise':
      return { kind: 'promise', now: { amount: c.amount === null ? '' : moneyText(c.amount), text: c.text ?? '' } }
  }
}

const above = (typed: string): { cents: number } | { problem: string } => {
  const read = readMoney(typed)
  return 'cents' in read && read.cents === 0 ? { problem: 'Type an amount above $0.' } : read
}

/** Without the choice of a job that is no longer there, so that another has to be chosen. */
function withoutGone(f: PartFields, known: (choice: string) => string): PartFields {
  if (f.kind === 'move') return { ...f, now: { ...f.now, from: known(f.now.from), to: known(f.now.to) } }
  if (f.kind === 'txn') return { ...f, now: { ...f.now, parts: f.now.parts.map((p) => ({ ...p, choice: known(p.choice) })) } }
  return f
}

/**
 * The change as typed, or what needs correcting. Whether it can be saved is worked out on the card, as for any other.
 * `waiting` are the new jobs that others may be for, by id.
 */
export function readFields(c: Change, typed: PartFields, l: Ledger, today: string, waiting: ReadonlyMap<string, string>): { change: Change } | { errors: PartErrors } {
  const start = fieldsFor(c, l, today)
  if (!start) return { errors: { gone: GONE } }
  const f = withoutGone(typed, (id) => jobStillThere(l, id, waiting))
  // One that was only looked at stays exactly as it came.
  if (JSON.stringify(f) === JSON.stringify(start)) return { change: c }
  if (c.type === 'add_job' && f.kind === 'job') {
    const read = readJobFields(f.now)
    return 'errors' in read ? read : { change: { type: c.type, ...read.value, accountId: c.accountId } }
  }
  if (c.type === 'change_job' && f.kind === 'job') {
    const found = changesTo(withoutRate(fieldsOfJob(l.jobs.find((j) => j.id === c.jobId)!, l)), f.now)
    if ('errors' in found) return found
    if (Object.keys(found.patch).length === 0) return { errors: { name: 'That leaves the job as it is. Change something, or leave this out.' } }
    return { change: { ...c, patch: found.patch } }
  }
  if (c.type === 'add_transaction' && f.kind === 'txn') {
    const isIn = f.now.direction === 'in'
    const read = readTxnFields(l, isIn ? { ...f.now, parts: [{ choice: NO_JOB, amount: '' }] } : f.now, today, undefined, waiting)
    if ('errors' in read) return read
    const { accountId, date, amount, description } = read.value
    const jobId = isIn || !placeOf(l, f.now).hasJobs ? null : jobIdOf(f.now.parts[0]!.choice)
    const isSamePlace = accountId === c.accountId && date === c.date
    return { change: { ...c, accountId, date, amount, description, jobId, inStart: isSamePlace ? c.inStart : null } }
  }
  if (c.type === 'give_jobs' && f.kind === 'txn') {
    // Only the jobs are asked for here, so a purchase with no name must not stop it.
    const read = readTxnFields(l, { ...f.now, name: f.now.name || '-' }, today, l.txns.find((t) => t.id === c.txnId)!, waiting)
    return 'errors' in read ? read : { change: { ...c, splits: read.value.splits! } }
  }
  if (c.type === 'move' && f.kind === 'move') {
    const [read, fromJobId, toJobId] = [above(f.now.amount), jobIdOf(f.now.from), jobIdOf(f.now.to)]
    const errors: PartErrors = {
      ...(fromJobId === '' && { from: CHOOSE_JOB }),
      ...(toJobId === '' ? { to: CHOOSE_JOB } : fromJobId === toJobId && { to: 'Choose two different places for the money.' }),
      ...('problem' in read && { amount: read.problem }),
    }
    return 'cents' in read && !errors.from && !errors.to ? { change: { ...c, fromJobId, toJobId, amount: read.cents } } : { errors }
  }
  if (c.type === 'promise' && f.kind === 'promise') {
    if (c.kind === 'own_words') {
      const text = f.now.text.trim()
      return text === '' ? { errors: { text: 'Type what you will do.' } } : { change: { ...c, text } }
    }
    const read = above(f.now.amount)
    return 'problem' in read ? { errors: { amount: read.problem } } : { change: { ...c, amount: read.cents } }
  }
  throw new Error('These fields are for another kind of change')
}
