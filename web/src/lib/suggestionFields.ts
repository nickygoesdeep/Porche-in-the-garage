import { workOut, type Change } from '../../../core/src/aiSuggestions.js'
import type { Of } from '../../../core/src/readChanges.js'
import { placeOf } from '../../../core/src/activity.js'
import { NO_JOB } from '../../../core/src/activityList.js'
import { MOST_NAME } from '../../../core/src/limits.js'
import type { Ledger } from '../../../core/src/types.js'
import { fieldsOfJob, readJobFields, type JobErrors, type JobFields } from './jobFields.js'
import { plainText } from './plainText.js'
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
  /** What it is about isn't there, and why. */
  gone?: string
}

/** The fields of one change that the person altered, by name, as they last left them. The rest follow what the form shows. */
export type Typed = Readonly<Record<string, unknown>>

const withTyped = (f: PartFields, typed: Typed) => ({ ...f, now: { ...f.now, ...typed } }) as PartFields

/** What was typed before, with whatever differs between two states of the form. */
export function typedOver(typed: Typed, before: PartFields, after: PartFields): Typed {
  const was: Typed = { ...before.now }
  return { ...typed, ...Object.fromEntries(Object.entries(after.now).filter(([key, value]) => value !== was[key])) }
}

export const NO_CHANGE = 'That leaves the job as it is. Change something, or leave this out.'
export const GONE = 'What this is about has gone, so there is nothing to change.'

const jobIdOf = (choice: string) => (choice === NO_JOB ? null : choice)
/** The interest rate is kept on the card or loan, so no suggestion about a job has one. Without an account the form doesn't ask. */
const withoutRate = (f: JobFields): JobFields => ({ ...f, accountId: null, rate: '' })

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
 * A change to a job as typed: what was suggested, with each field that the person altered as they left it. One that they set
 * to what the job then is already is no change. `l` has the job as the changes before this one leave it.
 */
function readJobChange(c: Of<'change_job'>, typed: Typed, l: Ledger, now: JobFields): { change: Change } | { errors: PartErrors } {
  const read = readJobFields(now)
  if ('errors' in read) return read
  const is = readJobFields(withoutRate(fieldsOfJob(l.jobs.find((j) => j.id === c.jobId)!, l)))
  const patch: Record<string, unknown> = { ...c.patch }
  for (const [field, key] of [['name', 'name'], ['amount', 'target'], ['due', 'dueDate'], ['repeat', 'repeat']] as const) {
    if (!(field in typed)) continue
    if ('value' in is && is.value[key] === read.value[key]) delete patch[key]
    else patch[key] = read.value[key]
  }
  if (Object.keys(patch).length === 0) return { errors: { name: NO_CHANGE } }
  return { change: { ...c, patch } }
}

/**
 * The change as typed, or what needs correcting. Whether it can be saved is worked out on the card, as for any other.
 * `waiting` are the new jobs that others may be for, by id.
 */
export function readFields(c: Change, typed: Typed, l: Ledger, today: string, waiting: ReadonlyMap<string, string>): { change: Change } | { errors: PartErrors } {
  const start = fieldsFor(c, l, today)
  if (!start) return { errors: { gone: GONE } }
  const f = withoutGone(withTyped(start, typed), (id) => jobStillThere(l, id, waiting))
  // One that was only looked at stays exactly as it came.
  if (JSON.stringify(f) === JSON.stringify(start)) return { change: c }
  if (c.type === 'add_job' && f.kind === 'job') {
    const read = readJobFields(f.now)
    return 'errors' in read ? read : { change: { type: c.type, ...read.value, accountId: c.accountId } }
  }
  if (c.type === 'change_job' && f.kind === 'job') {
    return readJobChange(c, typed, l, f.now)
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

/** One part of a suggestion while it is in the form. */
export interface Draft {
  change: Change
  out: boolean
  typed: Typed
}
export interface Reading {
  read: { change: Change } | { errors: PartErrors }
  /** What the form shows, for the part that is open. Null when there is nothing to fill in, and then `missing` says why. */
  fields: PartFields | null
  missing: string | null
}

/** Why a change has nothing to fill in. `add` is the suggestion's own new job, when that is what it is about. */
function whyMissing(c: Change, add: { change: Of<'add_job'>; out: boolean } | undefined, l: Ledger, ctx: Parameters<typeof workOut>[2]): string {
  if (c.type !== 'change_job') return GONE
  if (add) {
    const name = plainText(add.change.name, MOST_NAME)
    if (add.out) return `The new job "${name}" is left out, so there is nothing to change. Leave this out too, or keep the new job.`
    return `The new job "${name}" can't be added, so this can't be changed. ${workOut([add.change], l, ctx).problems[0]?.text ?? ''}`.trim()
  }
  const name = c.jobId === ctx.suggestionId ? undefined : ctx.waitingJobs.get(c.jobId)
  return name === undefined ? GONE : `The new job "${name}" has to be approved first. Then you can change this.`
}

/**
 * Every part as it now stands. A change to a job is made on what the parts before it leave, as they are typed or left out
 * by now, and not as they came: that is how they are saved.
 */
export function readAll(drafts: Draft[], open: number | null, l: Ledger, ctx: Parameters<typeof workOut>[2]): Reading[] {
  const readings: Reading[] = []
  const place = drafts.findIndex((d) => d.change.type === 'add_job')
  /** What is saved before a change to this job: the job itself if it is new, then the earlier changes to it. */
  function before(at: number, jobId: string): Ledger {
    const earlier = drafts.flatMap(({ change, out }, i): Change[] => {
      if (out || (i !== place && (i >= at || change.type !== 'change_job' || change.jobId !== jobId))) return []
      const { read } = readings[i]!
      return ['change' in read ? read.change : change]
    })
    return workOut(earlier, l, ctx).after
  }
  function readOne({ change, typed }: Draft, at: number): Reading {
    const isTyped = Object.keys(typed).length > 0
    if (!isTyped && at !== open) return { read: { change }, fields: null, missing: null }
    const on = change.type === 'change_job' ? before(at, change.jobId) : l
    const start = fieldsFor(change, on, ctx.today)
    if (start) return { read: readFields(change, typed, on, ctx.today, ctx.waitingJobs), fields: withTyped(start, typed), missing: null }
    const own = drafts[place]
    const add = change.type === 'change_job' && change.jobId === ctx.suggestionId && own?.change.type === 'add_job' ? { change: own.change, out: own.out } : undefined
    const missing = whyMissing(change, add, l, ctx)
    // One that nobody typed in can stay as it came, unless what it is about is no more.
    return { read: isTyped || missing === GONE ? { errors: { gone: missing } } : { change }, fields: null, missing }
  }
  // The new job is saved first, wherever it is in the list.
  if (place >= 0) readings[place] = readOne(drafts[place]!, place)
  drafts.forEach((draft, at) => (readings[at] ??= readOne(draft, at)))
  return readings
}
