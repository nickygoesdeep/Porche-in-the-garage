import { z } from 'zod'
import { hasJobs, placeOf } from '../../core/src/activity.js'
import { readChanges, workOut } from '../../core/src/aiSuggestions.js'
import { likelyDoubles, type Double } from '../../core/src/doubles.js'
import { availableIn, mostToMove } from '../../core/src/ledger.js'
import { debtsWithoutJob, nextDue } from '../../core/src/shortfall.js'
import { mostToPromise, promiseTargets } from '../../core/src/suggestPromise.js'
import type { Job, Ledger, Split, Txn } from '../../core/src/types.js'
import { loadSuggestions, loadWaiting } from '../../data/aiSuggestions.js'
import { loadPromises } from '../../data/promises.js'
import { WriteError } from '../../data/writes.js'
import { loadBooks, type Books } from './books.js'
import { about, leave } from './suggestionTools.js'
import { anyCents, CHANGED_SINCE, date, EQUATION, id, key, LOOK_FIRST, ONLY_SUGGESTS, positiveCents, refuseProblems, signedCents, suggestTool, ToolError, UNTRUSTED, type Caller } from './tool.js'
import { jobName, money, moneyOrNull } from './toolResults.js'
import { jobVersions, txnVersions } from './versions.js'

// Each of these leaves a suggestion and changes nothing. It is refused for what the person can't approve, as things are
// now. It holds what was asked for, even where that is so already, so that the same call again is the same suggestion.

const MOST_ROWS = 100
const ALREADY_SO = 'That is how it is already, so there is nothing to suggest.'
const WAITING_JOB = 'For a job you suggested with create_job that is still waiting, this is its suggestion_id.'

/** The one being sent, among those that wait. It has no id yet. */
const THIS = 'this'
const MAY_BE_THERE = 'Some of these may be there already: look at may_be_there_already. If one is the same, take this back with withdraw_suggestion and suggest the others with a new key.'

const addTransactions = suggestTool({
  name: 'add_transactions',
  title: 'Suggest transactions',
  description: `Suggests up to ${MOST_ROWS} purchases or money received that aren't in the app yet, for the person to approve all together. ${ONLY_SUGGESTS} It moves no real money. ${LOOK_FIRST} Look with list_transactions too, so nothing is suggested twice. If some may be there already, the answer says which in may_be_there_already. A purchase can be given a job. Money in always arrives with no job, and what it adds to the free money can get one from assign_money once it is approved. Not for moves between the person's own accounts, which they record in the app. ${UNTRUSTED}`,
  input: z.strictObject({
    key,
    ...about,
    transactions: z
      .array(
        z.strictObject({
          account_id: id,
          date: date.describe('YYYY-MM-DD, today or earlier.'),
          amount_cents: signedCents,
          description: z.string().trim().min(1).max(200).describe('Who it was with, in the bank’s words if you have them.'),
          job_id: id.optional().describe(`Only for money out. Leave it out if you are not sure. ${WAITING_JOB}`),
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
    const asked = rows.map((r) => ({
      type: 'add_transaction', account_id: r.account_id, date: r.date, amount: r.amount_cents, description: r.description,
      job_id: r.job_id ?? null, in_start: r.in_starting_balance ?? null,
    }))
    let doubles: [at: number, Double][] = []
    const left = await leave(caller, 'add_transactions', 'purchases', input, async (first) => {
      if (first && first.state !== 'waiting') return asked
      const books = await loadBooks(caller)
      if (!first) {
        const l = await withWaitingJobs(caller, books, rows.map((r) => r.job_id ?? null))
        refuse((r) => {
          const place = placeOf(l, { accountId: r.account_id, date: r.date, inStart: r.in_starting_balance ?? false })
          if (!place.account) return 'There is no account with that account_id.'
          if (place.account.archived) return 'That account is archived.'
          if (r.date > books.today) return "That date is in the future. Add it once it has happened."
          if (place.isFirstDay && r.in_starting_balance === undefined) return "That is the account's start_date. Ask the person whether its starting balance had this already, and say so in in_starting_balance."
          if (r.job_id === undefined) return null
          if (!place.hasJobs) return 'A row from before the account was set up, or on an account that counts toward net worth only, has no job. Leave job_id out.'
          return jobProblem(l, r.job_id)
        })
      }
      const others = (await loadWaiting(caller.db)).filter((s) => s.id !== first?.id)
      const all = [...others.map((s) => ({ id: s.id, changes: readChanges(s.content) ?? [] })), { id: THIS, changes: readChanges(asked) ?? [] }]
      doubles = [...(likelyDoubles(all, books.ledger).get(THIS) ?? [])].toSorted(([a], [b]) => a - b)
      return asked
    })
    if (doubles.length === 0) return left
    return {
      ...left,
      note: `${left.note} ${MAY_BE_THERE}`,
      may_be_there_already: doubles.map(([index, d]) => ({
        index, transaction_id: d.isWaiting ? null : d.id, suggestion_id: d.isWaiting ? d.id : null, date: d.date, amount: money(d.amount), name: d.name,
      })),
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

const categorizeTransactions = suggestTool({
  name: 'categorize_transactions',
  title: 'Suggest jobs for purchases',
  description: `Suggests which job each of up to ${MOST_ROWS} purchases was for, in place of what it says now, for the person to approve all together. ${ONLY_SUGGESTS} ${LOOK_FIRST} Only for money out: what money in added to the free money gets a job through assign_money. Give each one's version from list_transactions: if it has changed since, nothing is suggested. ${UNTRUSTED}`,
  input: z.strictObject({
    key: key.optional(),
    ...about,
    transactions: z
      .array(
        z.strictObject({
          transaction_id: id,
          version: z.string().min(1).max(64),
          jobs: z
            .array(
              z.strictObject({
                job_id: id.nullable().describe(`Null is "no job yet". ${WAITING_JOB}`),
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
    return leave(caller, 'categorize_transactions', 'sorting', input, async (first) => {
      // What was left out went with the content of the first.
      if (first?.content === null && rows.some((r) => r.jobs.some((p) => p.amount_cents === undefined))) return null
      const books = await loadBooks(caller)
      const ledger = first ? books.ledger : await withWaitingJobs(caller, books, rows.flatMap((r) => r.jobs.map((p) => p.job_id)))
      const found = rows.map((r) => ledger.txns.find((t) => t.id === r.transaction_id))
      // An amount left out is the whole purchase: as it was when this was first sent, where that is still known.
      const sent = new Map(readChanges(first?.content)?.flatMap((c) => (c.type === 'give_jobs' ? [[c.txnId, c.splits[0]!.amount] as const] : [])))
      const asked = rows.map((r, i) => r.jobs.map((p) => ({ job_id: p.job_id, amount: p.amount_cents ?? sent.get(r.transaction_id) ?? found[i]?.amount ?? null })))
      if (!first) {
        refuseProblems("Some of these can't be done, so none were.", rows.map((r, i) => {
          const t = found[i]
          if (!t) return 'There is no transaction with that transaction_id.'
          if (rows.findIndex((o) => o.transaction_id === r.transaction_id) < i) return 'That transaction is in the list twice.'
          if (t.amount >= 0) return 'That is money in, and this tool is only for money out. What it added to the free money can get a job from assign_money.'
          if (!hasJobs(ledger, t)) return "That one has no job: it is a transfer, a balance adjustment, history, or on an account that counts toward net worth only."
          if (r.jobs.length > 1 && r.jobs.some((p) => p.amount_cents === undefined)) return 'Give every part an amount_cents.'
          return r.jobs.map((p) => (p.job_id === null || t.splits.some((s) => s.jobId === p.job_id) ? null : jobProblem(ledger, p.job_id))).find((problem) => problem !== null) ?? null
        }))
        const wanted = rows.map((r, i) => ({ txn: found[i]!, version: r.version, splits: asked[i]!.map((p): Split => ({ jobId: p.job_id, amount: p.amount! })) }))
        const toDo = wanted.filter(({ txn, splits }) => !isSplitAs(txn, splits))
        if (toDo.length === 0) throw new ToolError(ALREADY_SO)
        const versions = await txnVersions(caller.db, toDo.map(({ txn }) => txn))
        const changed = toDo.filter(({ txn, version }) => versions.get(txn.id) !== version)
        if (changed.length > 0) throw new ToolError(CHANGED_SINCE, { changed_transaction_ids: changed.map(({ txn }) => txn.id) })
        if (toDo.some(({ txn, splits }) => splits.reduce((sum, s) => sum + s.amount, 0) !== txn.amount)) throw new WriteError('splits_do_not_match')
      }
      return rows.map((r, i) => ({ type: 'give_jobs', transaction_id: r.transaction_id, splits: asked[i] }))
    })
  },
})

/** The ledger with these jobs in it, empty, where one is only the id of a new job that this AI suggested and is still waiting. */
async function withWaitingJobs(caller: Caller, { ledger, today }: Books, ids: (string | null)[]): Promise<Ledger> {
  const missing = ids.filter((one) => one !== null && !ledger.jobs.some((j) => j.id === one)) as string[]
  if (missing.length === 0) return ledger
  let l = ledger
  for (const s of await loadSuggestions(caller.db, missing)) {
    if (s.state === 'declined') throw new ToolError('The person turned that job down.')
    if (s.state !== 'waiting') continue
    l = workOut(readChanges(s.content) ?? [], l, { today, suggestionId: s.id, hasOpenPromise: false, waitingJobs: new Map() }).after
  }
  return l
}

const assignMoneyTool = suggestTool({
  name: 'assign_money',
  title: 'Suggest moving money between jobs',
  description: `Suggests giving free money a job, taking it back, or moving it from one job to another. ${ONLY_SUGGESTS} ${LOOK_FIRST} Null is "no job yet", the free money. No real money moves. Only money that is there now can be moved, and what you suggested before has not moved any yet. Give what each end holds now: if either is different, nothing is suggested. ${EQUATION} ${UNTRUSTED}`,
  input: z.strictObject({
    key,
    ...about,
    from_job_id: id.nullable().describe('Null takes it from the free money.'),
    to_job_id: id.nullable().describe(`Null puts it back in the free money. ${WAITING_JOB} It holds 0.`),
    amount_cents: positiveCents,
    from_available_cents: anyCents.describe("The from job's available, or no_job_yet when it is null, as last read. Whole US cents: 1250 is $12.50."),
    to_available_cents: anyCents.describe("The to job's available, or no_job_yet when it is null, as last read. Whole US cents: 1250 is $12.50."),
  }),
  async run(caller, input) {
    const { from_job_id: fromJobId, to_job_id: toJobId, amount_cents: amount } = input
    if (fromJobId === toJobId) throw new ToolError('from_job_id and to_job_id must be different.')
    return leave(caller, 'assign_money', 'plan', input, async (first) => {
      if (!first) {
        const l = await withWaitingJobs(caller, await loadBooks(caller), [fromJobId, toJobId])
        if (fromJobId !== null && jobName(l, fromJobId) === null) throw new ToolError('There is no job with that from_job_id.')
        const problem = toJobId === null ? null : jobProblem(l, toJobId)
        if (problem) throw new ToolError(problem)
        if (availableIn(l, fromJobId) !== input.from_available_cents || availableIn(l, toJobId) !== input.to_available_cents) throw new WriteError('figures_changed')
        if (amount > mostToMove(l, fromJobId, toJobId)) throw new WriteError('not_enough_money')
      }
      return [{ type: 'move', from_job_id: fromJobId, to_job_id: toJobId, amount }]
    })
  },
})

const name = z.string().trim().min(1).max(100)
const target = anyCents.min(0).nullable()
const repeat = z.enum(['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly']).nullable()

/** What doesn't fit a job of this kind, if anything. Undefined is a field that wasn't given. */
function misfit(kind: Job['kind'], f: { amount_cents?: unknown; due_date?: unknown; repeat?: unknown }): string | null {
  const given = (value: unknown) => value !== undefined && value !== null
  if (kind !== 'bill' && given(f.repeat)) return 'Only a bill repeats. Leave repeat out.'
  if (kind === 'spending' && given(f.due_date)) return 'A spending job has no due date. Leave due_date out.'
  if (kind === 'debt' && given(f.amount_cents)) return 'What a debt job needs is what is owed. Leave amount_cents out.'
  return null
}

const createJob = suggestTool({
  name: 'create_job',
  title: 'Suggest a job',
  description:
    `Suggests a new job: something to set money aside for. ${ONLY_SUGGESTS} Its suggestion_id becomes the job's id, and assign_money and set_promise take it before then too. It starts empty, so use assign_money to suggest money for it. ${LOOK_FIRST} Look at list_jobs too, so there aren’t two for one thing. A bill has an amount, a due date and how often it repeats. Spending has an amount for each month. A goal has an amount and can have a date. A debt job pays off one card or loan, and each has at most one. ${UNTRUSTED}`,
  input: z.strictObject({
    key,
    ...about,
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
    return leave(caller, 'create_job', 'plan', input, async (first) => {
      const accountId = input.account_id ?? null
      if (!first) {
        const { ledger } = await loadBooks(caller)
        if (accountId !== null && !debtsWithoutJob(ledger).some((a) => a.id === accountId)) {
          throw new ToolError('That account_id is not a card or loan with a balance to pay off, or it has a job already.')
        }
      }
      return [{
        type: 'add_job', name: input.name, kind: input.kind, target: input.amount_cents ?? null, due_date: input.due_date ?? null, repeat: input.repeat ?? null, account_id: accountId,
      }]
    })
  },
})

const updateJobTool = suggestTool({
  name: 'update_job',
  title: 'Suggest changing a job',
  description: `Suggests a new name, amount, due date or repeat for a job. ${ONLY_SUGGESTS} ${LOOK_FIRST} Give only what should change, and its version from list_jobs: if the job has changed since, nothing is suggested. Null clears a value. What a job holds is changed with assign_money. Only the person can archive a job or mark a bill paid. ${UNTRUSTED}`,
  input: z.strictObject({
    key: key.optional(),
    ...about,
    job_id: id,
    version: z.string().min(1).max(64),
    name: name.optional(),
    amount_cents: target.optional().describe('Whole US cents: 1250 is $12.50.'),
    due_date: date.nullable().optional().describe("YYYY-MM-DD. For a bill, its next due date."),
    repeat: repeat.optional().describe('Only for a bill. Null is one that is paid once.'),
  }),
  async run(caller, input) {
    const values = { name: input.name, target: input.amount_cents, due_date: input.due_date, repeat: input.repeat }
    const fields = Object.entries(values).flatMap(([field, value]) => (value === undefined ? [] : [field]))
    if (fields.length === 0) throw new ToolError('Say what should change.')
    return leave(caller, 'update_job', 'plan', input, async (first) => {
      if (!first) {
        const books = await loadBooks(caller)
        if (jobProblem(books.ledger, input.job_id) && !jobProblem(await withWaitingJobs(caller, books, [input.job_id]), input.job_id)) {
          throw new ToolError('That job is still waiting for the person. Take it back with withdraw_suggestion and suggest it again as it should be.')
        }
        const gone = jobProblem(books.ledger, input.job_id)
        if (gone) throw new ToolError(gone)
        const job = books.ledger.jobs.find((j) => j.id === input.job_id)!
        const problem = misfit(job.kind, input)
        if (problem) throw new ToolError(problem)
        // A paid one-off has no next due date, and then its own is the one there is.
        const now = { name: job.name, target: job.target, due_date: nextDue(job, books.ledger, books.today) ?? job.dueDate, repeat: job.repeat }
        if (Object.entries(now).every(([field, value]) => [undefined, value].includes(values[field as keyof typeof values]))) throw new ToolError(ALREADY_SO)
        if ((await jobVersions(caller.db, [job], books)).get(job.id) !== input.version) throw new ToolError(CHANGED_SINCE)
      }
      return [{ type: 'change_job', job_id: input.job_id, fields, ...values }]
    })
  },
})

const PROMISE_OPEN = 'There is already an open promise. The person settles it in their check-in, and then a new one can be made.'

const setPromise = suggestTool({
  name: 'set_promise',
  title: 'Suggest this week’s promise',
  description: `Suggests the person's promise for the week. ${ONLY_SUGGESTS} ${LOOK_FIRST} There is one at a time. pay_debt: take this much off a card or loan. save: put this much in a goal or bill. limit: spend no more than this from a spending job. own_words: anything else, which only they can judge. A pay_debt promise can take more than its amount to keep, because new charges are paid first. The app shows them that figure before they approve it, and get_promises has it afterwards as pay_in_all: never work it out yourself. ${UNTRUSTED}`,
  input: z.strictObject({
    key,
    ...about,
    kind: z.enum(['pay_debt', 'save', 'limit', 'own_words']),
    account_id: id.optional().describe('For pay_debt: the card or loan.'),
    job_id: id.optional().describe(`For save and limit: the job. ${WAITING_JOB}`),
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

    return leave(caller, 'set_promise', 'promise', input, async (first) => {
      if (!first) {
        const books = await loadBooks(caller)
        if ((await loadPromises(caller.db)).some((p) => p.result === 'open')) throw new ToolError(PROMISE_OPEN)
        if (targetId !== null) {
          const l = kind === 'pay_debt' ? books.ledger : await withWaitingJobs(caller, books, [targetId])
          if (!promiseTargets(l, kind).some((t) => t.id === targetId)) {
            throw new ToolError('A promise of that kind can’t be about that. pay_debt needs a card or loan with a balance to pay off, save a goal or bill, and limit a spending job.')
          }
          const most = mostToPromise(l, kind, targetId)
          if (most !== null && amount !== null && amount > most) throw new ToolError('That is more than there is to pay off.', { most: moneyOrNull(most) })
        }
      }
      // The words of any other kind hold a name that can change, so the app makes them when it is approved.
      return [{ type: 'promise', kind, account_id: input.account_id ?? null, job_id: input.job_id ?? null, amount, text: isOwn ? input.text! : null }]
    })
  },
})

export const WRITE_TOOLS = [addTransactions, categorizeTransactions, assignMoneyTool, createJob, updateJobTool, setPromise]
