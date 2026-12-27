import { z } from 'zod'
import { hasJobs, placeOf } from '../../core/src/activity.js'
import { tidyMerchant, tidyText } from '../../core/src/dedupe.js'
import { availableIn, summary } from '../../core/src/ledger.js'
import { promiseTitle } from '../../core/src/promises.js'
import { debtsWithoutJob, nextDue } from '../../core/src/shortfall.js'
import { mostToPromise, promiseTargets } from '../../core/src/suggestPromise.js'
import { availableFrom } from '../../core/src/transfers.js'
import type { Job, Ledger, Split, Txn } from '../../core/src/types.js'
import { loadAsAdded } from '../../data/agentLog.js'
import { hasRowsOf, rowByKey } from '../../data/insertOnce.js'
import { addJob } from '../../data/jobs.js'
import { toJob, type Row } from '../../data/loadLedger.js'
import { addPromise, loadPromises, toPromise } from '../../data/promises.js'
import { addTxns, assignMoney, proposeJobs, updateJob, WriteError, type JobPatch } from '../../data/writes.js'
import { loadAfter, loadBooks } from './books.js'
import { addTool, anyCents, CHANGED_SINCE, changeTool, date, EQUATION, id, key, positiveCents, refuseProblems, signedCents, ToolError, UNTRUSTED, type Caller } from './tool.js'
import { jobName, jobView, money, moneyOrNull, promiseView, txnView } from './toolResults.js'
import { digest, jobVersions, txnVersions } from './versions.js'

const MOST_ROWS = 100
const NO_FIGURES = "It is saved, but the figures after it couldn't be loaded. Read them again."

/** Where the database keeps an AI's key. Two apps, or two tools, can pick the same one without meeting. 0011 goes by this exact shape to keep a key used. */
const storedKey = ({ clientId }: Caller, tool: string, theirs: string): string => `ai-${digest([clientId, tool, theirs])}`

const jobEnd = (l: Ledger, jobId: string | null) => ({ job_id: jobId, job_name: jobName(l, jobId), available: money(availableIn(l, jobId)) })

/** How much of the money in among these rows is there to assign, so that nobody goes looking for free money that isn't. */
function moneyInNote(l: Ledger, rows: Txn[]) {
  const available = availableFrom(l, rows)
  const note = available > 0
    ? 'This much of the money in is free money with no job yet. Use assign_money to give it one.'
    : 'None of the money in is available to assign. It paid off an old card balance, made up for free money that was below zero, is from before the account was set up, is on an account that counts toward net worth only, or has a job already.'
  return { available_to_assign: money(available), note }
}

/** Rows as they are now, with free money, or null when that can't be loaded. */
const rowsAfter = (caller: Caller, ids: string[]) =>
  loadAfter(async () => {
    const { ledger } = await loadBooks(caller)
    const rows = ids.flatMap((one) => ledger.txns.filter((t) => t.id === one))
    const versions = await txnVersions(caller.db, rows)
    return {
      no_job_yet: money(summary(ledger).noJobYet),
      ...(rows.some((t) => t.amount > 0) && { money_in: moneyInNote(ledger, rows) }),
      transactions: rows.map((t) => txnView(t, ledger, versions.get(t.id))),
    }
  })

const addTransactions = addTool({
  name: 'add_transactions',
  title: 'Add transactions',
  description: `Records up to ${MOST_ROWS} purchases or money received that aren't in the app yet, all or none. It moves no real money. Look with list_transactions first, so nothing is added twice. Each arrives not confirmed, for the person to look over. A purchase can be given a job. Money in always arrives with no job. The answer's money_in says how much of it is available to assign, which assign_money can give a job. Not for moves between the person's own accounts, which they record in the app. ${UNTRUSTED}`,
  input: z.strictObject({
    key,
    transactions: z
      .array(
        z.strictObject({
          account_id: id,
          date: date.describe('YYYY-MM-DD, today or earlier.'),
          amount_cents: signedCents,
          description: z.string().trim().min(1).max(200).describe('Who it was with, in the bank’s words if you have them.'),
          job_id: id.optional().describe('Only for money out. Leave it out if you are not sure.'),
          in_starting_balance: z.boolean().optional().describe("Needed only for a row on the account's start_date: whether the starting balance had it already."),
        }),
      )
      .min(1)
      .max(MOST_ROWS),
  }),
  async run(caller, input) {
    const rows = input.transactions
    const refuse = (problemOf: (r: (typeof rows)[number]) => string | null) => refuseProblems("Some of these can't be added, so none were.", rows.map(problemOf))
    refuse((r) => (r.amount_cents > 0 && r.job_id !== undefined ? 'Money in arrives with no job. Leave job_id out. What becomes free money can get one from assign_money.' : null))
    const stored = storedKey(caller, 'add_transactions', input.key)
    // What was added already was right when it was added, so a call sent again isn't judged by how things are now.
    const isAgain = await hasRowsOf(caller.db, stored)
    if (!isAgain) {
      const { ledger, today } = await loadBooks(caller)
      refuse((r) => {
        const place = placeOf(ledger, { accountId: r.account_id, date: r.date, inStart: r.in_starting_balance ?? false })
        if (!place.account) return 'There is no account with that account_id.'
        if (place.account.archived) return 'That account is archived.'
        if (r.date > today) return "That date is in the future. Add it once it has happened."
        if (place.isFirstDay && r.in_starting_balance === undefined) return "That is the account's start_date. Ask the person whether its starting balance had this already, and say so in in_starting_balance."
        if (r.job_id === undefined) return null
        if (!place.hasJobs) return 'A row from before the account was set up, or on an account that counts toward net worth only, has no job. Leave job_id out.'
        return jobProblem(ledger, r.job_id)
      })
    }
    const ids = await addTxns(
      caller.db,
      rows.map((r) => ({
        accountId: r.account_id,
        date: r.date,
        amount: r.amount_cents,
        description: tidyText(r.description),
        merchant: tidyMerchant(r.description),
        confirmed: false,
        ...(r.in_starting_balance !== undefined && { counted: !r.in_starting_balance }),
        ...(r.job_id !== undefined && { splits: [{ jobId: r.job_id, amount: r.amount_cents }] }),
      })),
      stored,
    )
    // The rows that are still there, when the call was made before.
    const removed = rows.length - ids.length
    const after = await rowsAfter(caller, ids)
    return {
      result: isAgain ? 'already_added' : 'added',
      transaction_ids: ids,
      ...(removed > 0 && { removed_since: { count: removed, note: 'The rest of what this call added has since been removed, and was not added again.' } }),
      ...(after ?? { note: NO_FIGURES }),
    }
  },
})

/** What is wrong with giving something this job, if anything. */
function jobProblem(l: Ledger, jobId: string): string | null {
  const job = l.jobs.find((j) => j.id === jobId)
  return !job ? 'There is no job with that job_id.' : job.archived ? 'That job is archived.' : null
}

const isSplitAs = (t: Txn, splits: Split[]): boolean => {
  const listed = (parts: Split[]) => JSON.stringify(parts.map((s) => `${s.jobId} ${s.amount}`).toSorted())
  return listed(t.splits) === listed(splits)
}

const categorizeTransactions = changeTool({
  name: 'categorize_transactions',
  title: 'Give purchases their jobs',
  description: `Says which job each of up to ${MOST_ROWS} purchases was for, all or none, in place of what it said before. Only for money out: what money in added to the free money gets a job through assign_money. Give each one's version from list_transactions: if it has changed since, nothing is done. Each goes back to not confirmed, for the person to look over. One already as you want it is left alone. ${UNTRUSTED}`,
  input: z.strictObject({
    transactions: z
      .array(
        z.strictObject({
          transaction_id: id,
          version: z.string().min(1).max(64),
          jobs: z
            .array(
              z.strictObject({
                job_id: id.nullable().describe('Null is "no job yet".'),
                amount_cents: anyCents.max(-1).optional().describe('Whole US cents, negative like the purchase: -1250 is $12.50. Leave it out when there is only one part. The parts must add up to the purchase.'),
              }),
            )
            .min(1)
            .max(20),
        }),
      )
      .min(1)
      .max(MOST_ROWS),
  }),
  async run(caller, input) {
    const rows = input.transactions
    const { ledger } = await loadBooks(caller)
    const found = rows.map((r) => ledger.txns.find((t) => t.id === r.transaction_id))
    refuseProblems("Some of these can't be done, so none were.", rows.map((r, i) => {
      const t = found[i]
      if (!t) return 'There is no transaction with that transaction_id.'
      if (rows.findIndex((o) => o.transaction_id === r.transaction_id) < i) return 'That transaction is in the list twice.'
      if (t.amount >= 0) return 'That is money in, and this tool is only for money out. What it added to the free money can get a job from assign_money.'
      if (!hasJobs(ledger, t)) return "That one has no job: it is a transfer, a balance adjustment, history, or on an account that counts toward net worth only."
      if (r.jobs.length > 1 && r.jobs.some((p) => p.amount_cents === undefined)) return 'Give every part an amount_cents.'
      return r.jobs.map((p) => (p.job_id === null || t.splits.some((s) => s.jobId === p.job_id) ? null : jobProblem(ledger, p.job_id))).find((problem) => problem !== null) ?? null
    }))

    const wanted = rows.map((r, i) => {
      const txn = found[i]!
      return { txn, version: r.version, splits: r.jobs.map((p): Split => ({ jobId: p.job_id, amount: p.amount_cents ?? txn.amount })) }
    })
    const toDo = wanted.filter(({ txn, splits }) => !isSplitAs(txn, splits))
    if (toDo.length > 0) {
      const versions = await txnVersions(caller.db, toDo.map(({ txn }) => txn))
      const changed = toDo.filter(({ txn, version }) => versions.get(txn.id) !== version)
      if (changed.length > 0) throw new ToolError(CHANGED_SINCE, { changed_transaction_ids: changed.map(({ txn }) => txn.id) })
      await proposeJobs(caller.db, toDo)
    }
    const after = await rowsAfter(caller, rows.map((r) => r.transaction_id))
    return {
      result: toDo.length > 0 ? 'changed' : 'already_so',
      changed_transaction_ids: toDo.map(({ txn }) => txn.id),
      ...(after ?? { note: NO_FIGURES }),
    }
  },
})

const assignMoneyTool = addTool({
  name: 'assign_money',
  title: 'Move money between jobs',
  description: `Gives free money a job, takes it back, or moves it from one job to another. Null is "no job yet", the free money. No real money moves. Only money that is there can be moved. Give what each end held when you decided: if either is different by now, nothing is done. ${EQUATION} ${UNTRUSTED}`,
  input: z.strictObject({
    key,
    from_job_id: id.nullable().describe('Null takes it from the free money.'),
    to_job_id: id.nullable().describe('Null puts it back in the free money.'),
    amount_cents: positiveCents,
    from_available_cents: anyCents.describe("The from job's available, or no_job_yet when it is null, as last read. Whole US cents: 1250 is $12.50."),
    to_available_cents: anyCents.describe("The to job's available, or no_job_yet when it is null, as last read. Whole US cents: 1250 is $12.50."),
  }),
  async run(caller, { from_job_id: fromJobId, to_job_id: toJobId, amount_cents: amount, ...rest }) {
    if (fromJobId === toJobId) throw new ToolError('from_job_id and to_job_id must be different.')
    const stored = storedKey(caller, 'assign_money', rest.key)
    const saved = await rowByKey(caller.db, 'assignments', stored)
    // Compared here rather than by the database, which would also compare the date, and it may be the next day by now.
    if (saved && (saved.from_job_id !== fromJobId || saved.to_job_id !== toJobId || saved.amount !== amount)) throw new WriteError('key_reused')
    if (!saved) {
      const { ledger, today } = await loadBooks(caller)
      if (fromJobId !== null && jobName(ledger, fromJobId) === null) throw new ToolError('There is no job with that from_job_id.')
      const problem = toJobId === null ? null : jobProblem(ledger, toJobId)
      if (problem) throw new ToolError(problem)
      await assignMoney(caller.db, {
        fromJobId, toJobId, amount, date: today, key: stored, seen: { from: rest.from_available_cents, to: rest.to_available_cents },
      })
    }
    const after = await loadAfter(async () => {
      const { ledger } = await loadBooks(caller)
      return { from: jobEnd(ledger, fromJobId), to: jobEnd(ledger, toJobId), no_job_yet: money(summary(ledger).noJobYet) }
    })
    return { result: saved ? 'already_moved' : 'moved', amount: money(amount), ...(after ?? { note: NO_FIGURES }) }
  },
})

const name = z.string().trim().min(1).max(100)
const target = anyCents.min(0).nullable()
const repeat = z.enum(['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly']).nullable()

/** The job as it is now, or null when that can't be loaded. */
const jobAfter = (caller: Caller, jobId: string) =>
  loadAfter(async () => {
    const books = await loadBooks(caller)
    const job = books.ledger.jobs.find((j) => j.id === jobId)
    if (!job) return null
    return { job: jobView(job, books, (await jobVersions(caller.db, [job], books)).get(job.id)) }
  })

/** What doesn't fit a job of this kind, if anything. Undefined is a field that wasn't given. */
function misfit(kind: Job['kind'], f: { amount_cents?: unknown; due_date?: unknown; repeat?: unknown }): string | null {
  const given = (value: unknown) => value !== undefined && value !== null
  if (kind !== 'bill' && given(f.repeat)) return 'Only a bill repeats. Leave repeat out.'
  if (kind === 'spending' && given(f.due_date)) return 'A spending job has no due date. Leave due_date out.'
  if (kind === 'debt' && given(f.amount_cents)) return 'What a debt job needs is what is owed. Leave amount_cents out.'
  return null
}

const createJob = addTool({
  name: 'create_job',
  title: 'Add a job',
  description:
    `Adds a job: something to set money aside for. It starts empty, so use assign_money to put money in it. Look at list_jobs first, so there aren’t two for one thing. A bill has an amount, a due date and how often it repeats. Spending has an amount for each month. A goal has an amount and can have a date. A debt job pays off one card or loan, and each has at most one. ${UNTRUSTED}`,
  input: z.strictObject({
    key,
    name,
    kind: z.enum(['bill', 'spending', 'goal', 'debt']),
    amount_cents: target.optional().describe('What it is meant to hold. Whole US cents: 1250 is $12.50. Not for a debt.'),
    due_date: date.nullable().optional().describe("YYYY-MM-DD. A bill's next due date, or when a goal or debt should be done."),
    repeat: repeat.optional().describe('Only for a bill. Leave it out for one that is paid once.'),
    account_id: id.optional().describe('Only for a debt, and needed then: the card or loan it pays off.'),
  }),
  async run(caller, input) {
    const problem = misfit(input.kind, input)
    if (problem) throw new ToolError(problem)
    if ((input.kind === 'debt') !== (input.account_id !== undefined)) throw new ToolError('A debt job needs an account_id, and no other kind has one.')
    const job = {
      name: input.name, kind: input.kind, target: input.amount_cents ?? null, dueDate: input.due_date ?? null, repeat: input.repeat ?? null, accountId: input.account_id ?? null,
    }
    const stored = storedKey(caller, 'create_job', input.key)
    const saved = await rowByKey(caller.db, 'jobs', stored)
    if (saved) {
      // The person may have changed it since, so what was asked for is compared with how it was first added.
      const first = toJob((await loadAsAdded(caller.db, saved.id)) ?? saved)
      if (Object.entries(job).some(([field, value]) => first[field as keyof Job] !== value)) throw new WriteError('key_reused')
    } else {
      const { ledger } = await loadBooks(caller)
      if (job.accountId !== null && !debtsWithoutJob(ledger).some((a) => a.id === job.accountId)) {
        throw new ToolError('That account_id is not a card or loan with a balance to pay off, or it has a job already.')
      }
    }
    const jobId: string = saved ? saved.id : (await addJob(caller.db, job, stored)).id
    return { result: saved ? 'already_added' : 'added', job_id: jobId, ...((await jobAfter(caller, jobId)) ?? { note: NO_FIGURES }) }
  },
})

const updateJobTool = changeTool({
  name: 'update_job',
  title: 'Change a job',
  description: `Changes a job's name, amount, due date or repeat. Give only what should change, and its version from list_jobs: if the job has changed since, nothing is done. Null clears a value. What a job holds is changed with assign_money. Only the person can archive a job or mark a bill paid. ${UNTRUSTED}`,
  input: z.strictObject({
    job_id: id,
    version: z.string().min(1).max(64),
    name: name.optional(),
    amount_cents: target.optional().describe('Whole US cents: 1250 is $12.50.'),
    due_date: date.nullable().optional().describe("YYYY-MM-DD. For a bill, its next due date."),
    repeat: repeat.optional().describe('Only for a bill. Null is one that is paid once.'),
  }),
  async run(caller, input) {
    const books = await loadBooks(caller)
    const { ledger, today } = books
    const job = ledger.jobs.find((j) => j.id === input.job_id)
    if (!job) throw new ToolError('There is no job with that job_id.')
    const problem = misfit(job.kind, input)
    if (problem) throw new ToolError(problem)
    if ([input.name, input.amount_cents, input.due_date, input.repeat].every((value) => value === undefined)) throw new ToolError('Say what should change.')

    const due = nextDue(job, ledger, today)
    // A paid one-off has no next due date, and then its own is the one there is.
    const shown = due ?? job.dueDate
    const patch: JobPatch = {
      ...(input.name !== undefined && input.name !== job.name && { name: input.name }),
      ...(input.amount_cents !== undefined && input.amount_cents !== job.target && { target: input.amount_cents }),
      ...(input.due_date !== undefined && input.due_date !== shown && { dueDate: input.due_date }),
      ...(input.repeat !== undefined && input.repeat !== job.repeat && { repeat: input.repeat }),
    }
    const isSo = Object.keys(patch).length === 0
    if (!isSo) {
      if ((await jobVersions(caller.db, [job], books)).get(job.id) !== input.version) throw new ToolError(CHANGED_SINCE)
      await updateJob(caller.db, job.id, patch, { today, seen: job, ...(job.kind === 'bill' && { nextDue: due }) })
    }
    return { result: isSo ? 'already_so' : 'changed', job_id: job.id, ...((await jobAfter(caller, job.id)) ?? { note: NO_FIGURES }) }
  },
})

const PROMISE_OPEN = 'There is already an open promise. The person settles it in their check-in, and then a new one can be made.'

const setPromise = addTool({
  name: 'set_promise',
  title: 'Make this week’s promise',
  description: `Makes the person's promise for the week, once they have agreed to it. There is one at a time. pay_debt: take this much off a card or loan. save: put this much in a goal or bill. limit: spend no more than this from a spending job. own_words: anything else, which only they can judge. The answer's pay_in_all is what must really be paid for a pay_debt promise: tell them that figure and never work it out yourself. ${UNTRUSTED}`,
  input: z.strictObject({
    key,
    kind: z.enum(['pay_debt', 'save', 'limit', 'own_words']),
    account_id: id.optional().describe('For pay_debt: the card or loan.'),
    job_id: id.optional().describe('For save and limit: the job.'),
    amount_cents: positiveCents.optional().describe('For every kind but own_words. Whole US cents: 5000 is $50.'),
    text: z.string().trim().min(1).max(500).optional().describe('Only for own_words: the promise itself.'),
  }),
  async run(caller, input) {
    const { kind } = input
    const isOwn = kind === 'own_words'
    const has = (field: 'account_id' | 'job_id' | 'amount_cents' | 'text') => input[field] !== undefined
    const fits = has('text') === isOwn && has('amount_cents') === !isOwn && has('account_id') === (kind === 'pay_debt') && has('job_id') === (kind === 'save' || kind === 'limit')
    if (!fits) throw new ToolError('Give account_id and amount_cents for pay_debt, job_id and amount_cents for save or limit, and only text for own_words.')
    const targetId = input.account_id ?? input.job_id ?? null
    const amount = input.amount_cents ?? null

    const stored = storedKey(caller, 'set_promise', input.key)
    const isSame = (saved: Row) => {
      const p = toPromise(saved)
      return p.kind === kind && p.targetId === targetId && p.amount === amount && (!isOwn || p.text === input.text)
    }
    const saved = await rowByKey(caller.db, 'promises', stored)
    if (saved && !isSame(saved)) throw new WriteError('key_reused')
    const { ledger, today } = await loadBooks(caller)
    if (saved) return { result: 'already_made', promise: promiseView(toPromise(saved), ledger) }

    if ((await loadPromises(caller.db)).some((p) => p.result === 'open')) throw new ToolError(PROMISE_OPEN)
    if (targetId !== null) {
      if (!promiseTargets(ledger, kind).some((t) => t.id === targetId)) {
        throw new ToolError('A promise of that kind can’t be about that. pay_debt needs a card or loan with a balance to pay off, save a goal or bill, and limit a spending job.')
      }
      const most = mostToPromise(ledger, kind, targetId)
      if (most !== null && amount !== null && amount > most) throw new ToolError('That is more than there is to pay off.', { most: moneyOrNull(most) })
    }
    const text = isOwn ? input.text! : promiseTitle({ kind, targetId, amount, text: '' }, ledger)
    try {
      const made = await addPromise(caller.db, { kind, targetId, amount, text, madeOn: today }, stored)
      return { result: 'made', promise: promiseView(made, ledger) }
    } catch (error) {
      // Another one was made in between: by this same call sent twice at once, or not.
      if (!(error instanceof WriteError) || error.code !== 'duplicate') throw error
      const other = await rowByKey(caller.db, 'promises', stored)
      if (other && isSame(other)) return { result: 'already_made', promise: promiseView(toPromise(other), ledger) }
      throw new ToolError(PROMISE_OPEN)
    }
  },
})

export const WRITE_TOOLS = [addTransactions, categorizeTransactions, assignMoneyTool, createJob, updateJobTool, setPromise]
