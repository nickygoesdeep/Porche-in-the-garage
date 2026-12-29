import { hasJobs, placeOf } from './activity.js'
import { changeJob, toJobRow, type JobPatch } from './changeJob.js'
import { withEdit, withNew } from './changes.js'
import { tidyMerchant, tidyText } from './dedupe.js'
import { accountBalance, afterMove, allAvailable, mostToMove, summary } from './ledger.js'
import { FIRST_DATE, MOST_CENTS } from './limits.js'
import { formatCents } from './money.js'
import { payNeeded, promiseTitle } from './promises.js'
import { isWhole, readChanges, type Change, type Of } from './readChanges.js'
import { debtsWithoutJob } from './shortfall.js'
import { mostToPromise, promiseTargets } from './suggestPromise.js'
import type { Cents, Job, Ledger, Split } from './types.js'

export { readChanges, type Change }

/** What approve_suggestion takes, in snake_case, dates and cents only. */
export interface Writes {
  jobs: object[]
  job_changes: object[]
  transactions: object[]
  given: object[]
  moves: object[]
  promise: object | null
}

export interface Worked {
  /** Without the changes that have a problem. */
  writes: Writes
  /** Also without them, except that money for a job still waiting is shown as if the job were there. */
  after: Ledger
  /** By the change's place in the list, which can have more than one. Any at all, and it can't be approved as it is. */
  problems: { index: number; text: string }[]
  freeMoney: { from: Cents; to: Cents }
  /** Only those that differ. */
  balances: { accountId: string; from: Cents; to: Cents }[]
  /** Likewise. */
  jobs: { jobId: string; from: Cents; to: Cents }[]
  /** For a promise to pay a debt: all that must be paid, new charges included. As in the check-in. */
  payTold: Cents | null
}

interface Context {
  today: string
  suggestionId: string
  hasOpenPromise: boolean
  /** New jobs still waiting, by the suggestion that would add them. */
  waitingJobs: Map<string, string>
}

/** The order that changes are saved in, so that each finds what it needs. */
const ORDER: Change['type'][] = ['add_job', 'change_job', 'add_transaction', 'give_jobs', 'move', 'promise']

/** What one change comes to: a ledger and what to save, or why not. Both, when it only has to wait for a new job. */
type Step = { problem: string | string[]; after?: Ledger } | { problem?: undefined; after: Ledger; row: object | null }

/** What there is to go by while working out one change after another. */
interface Now extends Context {
  l: Ledger
  /** The purchases that an earlier change gave their jobs. */
  given: Set<string>
}

const GONE = 'That job is gone. Choose another.'
const NO_FIT = "That doesn't fit this kind of job."
const toSplitRows = (splits: Split[]) => splits.map((s) => ({ job_id: s.jobId, amount: s.amount }))

const newJob = (id: string, over: Pick<Job, 'name' | 'kind'> & Partial<Job>): Job =>
  ({ id, target: null, dueDate: null, repeat: null, accountId: null, archived: false, paidThrough: null, paymentsAfter: null, ...over })
const withJob = (l: Ledger, job: Job): Ledger => ({ ...l, jobs: [...l.jobs, job] })

const jobProblem = (l: Ledger, id: string): string | null => {
  const job = l.jobs.find((j) => j.id === id)
  return !job ? GONE : job.archived ? 'That job is closed. Choose another.' : null
}

/** What is wrong with these jobs, if anything, and the ledger with those that are still waiting in it, empty. */
function lookUp({ l, waitingJobs }: Now, ids: (string | null)[], problemOf = jobProblem): { wrong: string | null; waits: string | null; there: Ledger } {
  const [known, waiting] = [ids.filter((id) => id !== null && !waitingJobs.has(id)), ids.filter((id) => id !== null && waitingJobs.has(id))]
  const named = waiting.map((id) => ({ id: id!, name: waitingJobs.get(id!)! }))
  return {
    wrong: known.map((id) => problemOf(l, id!)).find((problem) => problem !== null) ?? null,
    waits: named[0] ? `Approve the new job "${named[0].name}" first.` : null,
    there: named.filter(({ id }) => !l.jobs.some((j) => j.id === id)).reduce((so, { id, name }) => withJob(so, newJob(id, { name, kind: 'goal' })), l),
  }
}

const done = (waits: string | null, after: Ledger, row: object | null): Step => (waits === null ? { after, row } : { problem: waits, after })

function addTransaction(c: Of<'add_transaction'>, now: Now, index: number): Step {
  const { accountId, date, amount, jobId } = c
  const place = placeOf(now.l, { accountId, date, inStart: c.inStart ?? false })
  if (!place.account) return { problem: 'That account is gone.' }
  if (place.account.archived) return { problem: 'That account is closed.' }
  if (date > now.today) return { problem: 'That date is in the future.' }
  if (place.isFirstDay && c.inStart === null) return { problem: 'Say whether the starting balance already includes this.' }
  if (jobId !== null && amount > 0) return { problem: "Money in can't have a job." }
  if (jobId !== null && !place.hasJobs) return { problem: "That purchase can't have a job." }
  const { wrong, waits, there } = lookUp(now, [jobId])
  if (wrong) return { problem: wrong }
  const row = { date, amount, description: tidyText(c.description), merchant: tidyMerchant(c.description), confirmed: false, counted: place.counted }
  const splits = [{ jobId, amount }]
  return done(
    waits,
    withNew(there, { ...row, id: `${now.suggestionId}#${index}`, accountId, splits }),
    { ...row, account_id: accountId, splits: toSplitRows(splits) },
  )
}

function giveJobs({ txnId, splits }: Of<'give_jobs'>, now: Now): Step {
  const txn = now.l.txns.find((t) => t.id === txnId)
  if (!txn) return { problem: 'That purchase is gone.' }
  if (now.given.has(txnId)) return { problem: 'That purchase is in the list twice.' }
  if (txn.amount >= 0) return { problem: "Money in can't have a job." }
  if (!hasJobs(now.l, txn)) return { problem: "That purchase can't have a job." }
  // A closed job that it has already can stay.
  const { wrong, waits, there } = lookUp(now, splits.map((s) => s.jobId).filter((id) => !txn.splits.some((s) => s.jobId === id)))
  if (wrong) return { problem: wrong }
  if (splits.some((s) => s.amount > 0) || splits.reduce((sum, s) => sum + s.amount, 0) !== txn.amount) {
    return { problem: 'The parts no longer add up to that purchase.' }
  }
  now.given.add(txnId)
  return done(waits, withEdit(there, txnId, { splits, confirmed: true }), { id: txnId, splits: toSplitRows(splits) })
}

/** Whether a job of this kind can have these. A debt job needs what is owed, so it has no target of its own. */
const fitsKind = (kind: Job['kind'], { target, dueDate, repeat }: JobPatch): boolean =>
  (kind === 'bill' || !repeat) && (kind !== 'spending' || !dueDate) && (kind !== 'debt' || (target ?? null) === null)

function addJob(c: Of<'add_job'>, { l, suggestionId }: Now): Step {
  const { type: _, name, accountId, ...rest } = c
  if (!fitsKind(c.kind, c) || (c.kind === 'debt') !== (accountId !== null)) return { problem: NO_FIT }
  if (accountId !== null) {
    const account = l.accounts.find((a) => a.id === accountId)
    if (!account) return { problem: 'That account is gone.' }
    if (account.kind !== 'card' && account.kind !== 'loan') return { problem: NO_FIT }
    if (account.archived) return { problem: 'That account is closed.' }
    if (l.jobs.some((j) => j.accountId === accountId)) return { problem: 'That card or loan has a job already.' }
    if (!debtsWithoutJob(l).includes(account)) return { problem: 'There is nothing left to pay on that.' }
  }
  const job = newJob(suggestionId, { ...rest, name: tidyText(name), accountId })
  const row = { id: job.id, name: job.name, kind: job.kind, target: job.target, due_date: job.dueDate, repeat: job.repeat, account_id: job.accountId }
  return { after: withJob(l, job), row }
}

function editJob({ jobId, patch }: Of<'change_job'>, now: Now): Step {
  const { l, today } = now
  const { wrong, waits } = lookUp(now, [jobId])
  const problem = wrong ?? waits
  if (problem) return { problem }
  const job = l.jobs.find((j) => j.id === jobId)!
  if (!fitsKind(job.kind, patch)) return { problem: NO_FIT }
  const changes = changeJob(job, l, { ...patch, ...(patch.name !== undefined && { name: tidyText(patch.name) }) }, today)
  // A bill's paid dates go to the day before its new due date, and there may be no such day.
  if ((changes.paidThrough ?? FIRST_DATE) < FIRST_DATE) return { problem: NO_FIT }
  const row = Object.keys(changes).length > 0 ? { id: jobId, patch: toJobRow(changes) } : null
  return { after: { ...l, jobs: l.jobs.map((j) => (j.id === jobId ? { ...j, ...changes } : j)) }, row }
}

function moveMoney({ fromJobId, toJobId, amount }: Of<'move'>, now: Now): Step {
  if (fromJobId === toJobId) return { problem: 'Choose two different places for the money.' }
  // A closed job can still give back what it holds.
  const { wrong, waits, there } = lookUp(now, [fromJobId, toJobId], (l, id) => {
    const problem = jobProblem(l, id)
    return id === fromJobId && problem !== GONE ? null : problem
  })
  if (wrong) return { problem: wrong }
  const most = mostToMove(there, fromJobId, toJobId)
  if (amount > most) {
    const short = `There is only ${formatCents(most)} to move.`
    if (waits === null) return { problem: short }
    // One still waiting has nothing to give yet, which goes without saying.
    return { problem: fromJobId !== null && now.waitingJobs.has(fromJobId) ? waits : [waits, short] }
  }
  const row = { from_job_id: fromJobId, to_job_id: toJobId, amount, date: now.today }
  return done(waits, afterMove(there, { fromJobId, toJobId, amount }, now.today), row)
}

function makePromise({ kind, targetId, amount, text }: Of<'promise'>, now: Now): Step {
  const { l, today } = now
  if (now.hasOpenPromise) return { problem: 'You already have a promise for this week.' }
  if (kind === 'own_words') {
    return { after: l, row: { kind, account_id: null, job_id: null, amount: null, text: text!.trim(), pay_told: null, made_on: today } }
  }
  const { waits } = lookUp(now, [targetId])
  if (waits) return { problem: waits }
  if (!promiseTargets(l, kind).some((t) => t.id === targetId)) return { problem: "You can't make that promise any more." }
  if (amount! > (mostToPromise(l, kind, targetId!) ?? MOST_CENTS)) return { problem: 'That is more than is owed.' }
  const isDebt = kind === 'pay_debt'
  const row = {
    kind, account_id: isDebt ? targetId : null, job_id: isDebt ? null : targetId, amount, text: promiseTitle({ kind, targetId, amount, text: '' }, l),
    pay_told: isDebt ? payNeeded({ kind, targetId, amount }, l) : null, made_on: today,
  }
  return { after: l, row }
}

/** The jobs that a change needs to be there. */
function jobsOf(c: Change): (string | null)[] {
  switch (c.type) {
    case 'add_transaction':
    case 'change_job': return [c.jobId]
    case 'give_jobs': return c.splits.map((s) => s.jobId)
    case 'move': return [c.fromJobId, c.toJobId]
    case 'promise': return [c.targetId]
    case 'add_job': return []
  }
}

function step(c: Change, now: Now, index: number): Step {
  // The same words as for what the database refuses.
  if (!isWhole(c)) return { problem: "Some of those details aren't valid." }
  switch (c.type) {
    case 'add_transaction': return addTransaction(c, now, index)
    case 'give_jobs': return giveJobs(c, now)
    case 'add_job': return addJob(c, now)
    case 'change_job': return editJob(c, now)
    case 'move': return moveMoney(c, now)
    case 'promise': return makePromise(c, now)
  }
}

const LISTS = { add_job: 'jobs', change_job: 'job_changes', add_transaction: 'transactions', give_jobs: 'given', move: 'moves' } as const

/** The figures that are different between the two. A job that is only in the second one held nothing. */
function figures(before: Ledger, after: Ledger): Pick<Worked, 'after' | 'freeMoney' | 'balances' | 'jobs'> {
  const [had, has] = [allAvailable(before), allAvailable(after)]
  const differs = ({ from, to }: { from: Cents; to: Cents }) => from !== to
  return {
    after,
    freeMoney: { from: summary(before).noJobYet, to: summary(after).noJobYet },
    balances: after.accounts.map(({ id }) => ({ accountId: id, from: accountBalance(before, id), to: accountBalance(after, id) })).filter(differs),
    jobs: after.jobs.map(({ id }) => ({ jobId: id, from: had.get(id) ?? 0, to: has.get(id)! })).filter(differs),
  }
}

/** `waitingJobs` here has only jobs that are not there. */
function work(changes: Change[], l: Ledger, ctx: Context): Worked {
  const now: Now = { ...ctx, l, given: new Set() }
  const writes: Writes = { jobs: [], job_changes: [], transactions: [], given: [], moves: [], promise: null }
  const problems: Worked['problems'] = []
  let payTold: Cents | null = null
  let hasBadJob = false
  const inTurn = changes.map((c, index) => ({ c, index })).toSorted((a, b) => ORDER.indexOf(a.c.type) - ORDER.indexOf(b.c.type))
  for (const { c, index } of inTurn) {
    // What is wrong with its own new job is the one thing to say.
    if (hasBadJob && jobsOf(c).includes(ctx.suggestionId)) continue
    const result = step(c, now, index)
    now.l = result.after ?? now.l
    if (result.problem !== undefined) {
      problems.push(...[result.problem].flat().map((text) => ({ index, text })))
      hasBadJob ||= c.type === 'add_job'
    } else if (c.type === 'promise') {
      writes.promise = result.row
      now.hasOpenPromise = true
      if (c.kind === 'pay_debt') payTold = payNeeded(c, now.l)
    } else if (result.row) {
      writes[LISTS[c.type]].push(result.row)
    }
  }
  return { writes, problems: problems.toSorted((a, b) => a.index - b.index), payTold, ...figures(l, now.l) }
}

/** Leaves out jobs that were added since the list was loaded. */
const stillWaiting = (waitingJobs: Context['waitingJobs'], l: Ledger) =>
  new Map([...waitingJobs].filter(([id]) => !l.jobs.some((j) => j.id === id)))

/**
 * What approving these changes would do, and what is in the way. Each is worked out on the ledger the last one left, in
 * the order they are saved, whatever order they are listed in.
 */
export function workOut(changes: Change[], l: Ledger, ctx: Context): Worked {
  const waitingJobs = stillWaiting(ctx.waitingJobs, l)
  // Its own new job is added first, so the rest don't wait for it.
  waitingJobs.delete(ctx.suggestionId)
  return work(changes, l, { ...ctx, waitingJobs })
}

/**
 * Several suggestions at once, in order, each on the ledger the last one left. One with a problem can't be approved, so it
 * counts for nothing in those after it, nor in the total.
 */
export function workOutAll(
  all: { id: string; changes: Change[] }[],
  l: Ledger,
  ctx: Omit<Context, 'suggestionId'>,
): { each: Map<string, Worked>; total: Pick<Worked, 'after' | 'freeMoney' | 'balances' | 'jobs'> } {
  const each = new Map<string, Worked>()
  const waitingJobs = stillWaiting(ctx.waitingJobs, l)
  let { hasOpenPromise } = ctx
  let after = l
  for (const { id, changes } of all) {
    const others = new Map(waitingJobs)
    others.delete(id)
    const worked = work(changes, after, { ...ctx, hasOpenPromise, suggestionId: id, waitingJobs: others })
    each.set(id, worked)
    if (worked.problems.length > 0) continue
    after = worked.after
    if (worked.writes.jobs.length > 0) waitingJobs.delete(id)
    hasOpenPromise ||= worked.writes.promise !== null
  }
  return { each, total: figures(l, after) }
}

/**
 * Jobs, job changes, purchases, jobs for purchases, moves, promises; oldest first within each. One with several of these
 * goes by the first of them, and one that can't be read goes last.
 */
export function inOrder<T extends { id: string; createdAt: string; content: unknown }>(all: T[]): T[] {
  const placed = all.map((s) => ({ s, place: Math.min(...(readChanges(s.content)?.map((c) => ORDER.indexOf(c.type)) ?? [ORDER.length])) }))
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  return placed.toSorted((a, b) => a.place - b.place || compare(a.s.createdAt, b.s.createdAt) || compare(a.s.id, b.s.id)).map(({ s }) => s)
}
