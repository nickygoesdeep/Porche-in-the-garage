import { z } from 'zod'
import { compareNewest, filterRows, inNewestOrder, NO_FILTERS, NO_JOB, type Place } from '../../core/src/activityList.js'
import { netWorthHistory } from '../../core/src/balances.js'
import { cashFlow, pairsInFlow } from '../../core/src/cashflow.js'
import { currentDue, isUnderway, neighboursOf, reviewedIn, steps } from '../../core/src/checkin.js'
import { availableIn, summary } from '../../core/src/ledger.js'
import { accountsInOrder, jobsInOrder } from '../../core/src/listOrder.js'
import { changedSince } from '../../core/src/promises.js'
import { toCheck, transfersToSuggest } from '../../core/src/review.js'
import { suggest } from '../../core/src/suggest.js'
import { promiseIdeas } from '../../core/src/suggestPromise.js'
import { loadRules } from '../../data/rules.js'
import { loadDismissals } from '../../data/suggestions.js'
import { loadBooks, loadWeek } from './books.js'
import { date, EQUATION, id, readTool, ToolError, UNTRUSTED } from './tool.js'
import { accountName, accountView, figuresOf, jobName, jobView, money, moneyOrNull, openPromiseView, promiseView, txnView } from './toolResults.js'
import { jobVersions, txnVersions } from './versions.js'

const NOTHING = z.strictObject({})
const MOST_ROWS = 100
const MOST_SETTLED = 52

const getOverview = readTool({
  name: 'get_overview',
  title: 'Overview',
  description: `Where the person's money stands today, the same as their home screen. Start here. ${EQUATION} "missing" says how far no_job_yet is below zero: from_jobs is what jobs could give back, and short is what no job can make up. ${UNTRUSTED}`,
  input: NOTHING,
  async run(caller) {
    const { ledger, profile, today, checkins, overview: o } = await loadWeek(caller)
    const due = currentDue(profile.checkinDay, checkins, today)
    return {
      today,
      ...figuresOf(o),
      missing: { total: money(o.missing.total), from_jobs: money(o.missing.fromJobs), short: money(o.missing.short) },
      overspent_jobs: o.overspent.map(({ job, by }) => ({ job_id: job.id, name: job.name, overspent_by: money(by) })),
      next_bills: o.nextBills.map(({ job, due: on, standing: s }) => ({
        job_id: job.id, name: job.name, due_date: on, state: s.state, available: money(s.available), needed: moneyOrNull(s.needed), short: money(s.short),
      })),
      promise: o.promise && openPromiseView(o.promise, ledger),
      next_check_in: { date: due.dueDate, open_now: due.isOpen },
    }
  },
})

const listAccounts = readTool({
  name: 'list_accounts',
  title: 'Accounts',
  description: `Every account with its balance. A negative balance is money owed. On a card, paying_off_over_time is the old balance and new_charges is the rest of what it owes. ${EQUATION} ${UNTRUSTED}`,
  input: NOTHING,
  async run(caller) {
    const { ledger } = await loadBooks(caller)
    return { accounts: accountsInOrder(ledger.accounts).map((a) => accountView(a, ledger)) }
  },
})

const PLACE = z.tuple([z.iso.date(), z.string().max(40), id])
const cursorOf = ({ date: on, createdAt, id: row }: Place): string => Buffer.from(JSON.stringify([on, createdAt, row])).toString('base64url')
function placeOf(cursor: string): Place {
  let read: unknown = null
  try {
    read = JSON.parse(Buffer.from(cursor, 'base64url').toString())
  } catch {
    // Refused below, like any other cursor this server didn't make.
  }
  const place = PLACE.safeParse(read)
  if (!place.success) throw new ToolError("That cursor isn't valid. Leave it out to start from the newest.")
  const [on, createdAt, row] = place.data
  return { date: on, createdAt, id: row }
}

const listTransactions = readTool({
  name: 'list_transactions',
  title: 'Transactions',
  description: `Transactions, newest first, with any filters you give all applied together. "total" is how many match. When "more" is true, call again with the same filters and next_cursor. Money out is negative. "off_old_balance" is the part of money in on a card that paid off its old balance: it added no free money. "counted": false is history from before the account was set up, which changes no figure. "confirmed": false means the person hasn't looked it over yet. ${UNTRUSTED}`,
  input: z.strictObject({
    from_date: date.optional().describe('On or after this day, YYYY-MM-DD.'),
    to_date: date.optional().describe('On or before this day, YYYY-MM-DD.'),
    account_id: id.optional(),
    job_id: z.union([id, z.literal(NO_JOB)]).optional().describe(`A job's id, or "${NO_JOB}" for rows with some part that has no job.`),
    search: z.string().min(1).max(100).optional().describe('Part of a merchant, a description or an amount such as 12.50.'),
    needs_job: z.boolean().optional().describe('True for only purchases that still need a job.'),
    limit: z.int().min(1).max(MOST_ROWS).default(50),
    cursor: z.string().min(1).max(300).optional().describe('next_cursor from the page before.'),
  }),
  async run(caller, f) {
    const after = f.cursor === undefined ? null : placeOf(f.cursor)
    const { ledger } = await loadBooks(caller)
    // An empty list would say there is nothing there, when it is the id that is wrong.
    if (f.account_id !== undefined && accountName(ledger, f.account_id) === null) throw new ToolError('There is no account with that account_id.')
    if (f.job_id !== undefined && f.job_id !== NO_JOB && jobName(ledger, f.job_id) === null) throw new ToolError('There is no job with that job_id.')
    const found = filterRows(ledger, inNewestOrder(ledger.txns), {
      ...NO_FILTERS, search: f.search ?? '', account: f.account_id ?? '', job: f.job_id ?? '', onlyNeedsJob: f.needs_job ?? false,
    }).filter((t) => (f.from_date === undefined || t.date >= f.from_date) && (f.to_date === undefined || t.date <= f.to_date))
    const rest = after === null ? found : found.filter((t) => compareNewest(after, t) < 0)
    const page = rest.slice(0, f.limit)
    const more = rest.length > page.length
    const versions = await txnVersions(caller.db, page)
    return {
      total: found.length,
      transactions: page.map((t) => txnView(t, ledger, versions.get(t.id))),
      more,
      next_cursor: more ? cursorOf(page.at(-1)!) : null,
    }
  },
})

const listJobs = readTool({
  name: 'list_jobs',
  title: 'Jobs',
  description: `Every job (what money is set aside for) with what it holds. "available" is what is in it now, and below zero is overspent. "amount" is what it is meant to hold, "needed" is what "available" is measured against now, and "short" is how much more it needs now. A bill's due_date is its next unpaid one. An archived job has no state, needed, short or due_date. ${EQUATION} ${UNTRUSTED}`,
  input: NOTHING,
  async run(caller) {
    const books = await loadBooks(caller)
    const jobs = jobsInOrder(books.ledger.jobs)
    const versions = await jobVersions(caller.db, jobs, books)
    return { no_job_yet: money(summary(books.ledger).noJobYet), jobs: jobs.map((j) => jobView(j, books, versions.get(j.id))) }
  },
})

const getCheckin = readTool({
  name: 'get_checkin',
  title: 'Weekly check-in',
  description: `The weekly check-in: when it is, its steps with how many things each has to do, and suggestions. Suggested moves are in order, and each one's from_available and to_available are what is there now, which is what assign_money needs. A null job is "no job yet". They leave out what is waiting for the person to approve, so look at list_suggestions first, and talk them over with the person before you suggest them with assign_money. Nothing moves until they approve it in the app. Only the person can finish a check-in, confirm transactions or settle a promise, in the app. ${EQUATION} ${UNTRUSTED}`,
  input: NOTHING,
  async run(caller) {
    const [week, rules, dismissed] = await Promise.all([loadWeek(caller), loadRules(caller.db), loadDismissals(caller.db)])
    const { ledger, profile, today, checkins, overview: o } = week
    const due = currentDue(profile.checkinDay, checkins, today)
    const waiting = toCheck(ledger, rules, dismissed, today)
    const suggested = suggest(ledger, today)
    return {
      today,
      date: due.dueDate,
      open_now: due.isOpen,
      begun: isUnderway(due.dueDate, checkins),
      steps: steps(ledger, o.promise?.promise ?? null, today, waiting.total),
      to_check: { transactions: waiting.rows.length, possible_transfers: waiting.pairs.length, possible_bills: waiting.bills.length },
      suggested_moves: suggested.map(({ fromJobId, toJobId, amount, why }) => ({
        from_job_id: fromJobId, from_job_name: jobName(ledger, fromJobId), to_job_id: toJobId, to_job_name: jobName(ledger, toJobId),
        amount: money(amount), from_available: money(availableIn(ledger, fromJobId)), to_available: money(availableIn(ledger, toJobId)), why_the_job: why,
      })),
      promise_ideas: promiseIdeas(ledger, today).map(({ kind, targetId, amount }) => ({
        kind, target_id: targetId, target_name: kind === 'pay_debt' ? accountName(ledger, targetId) : jobName(ledger, targetId), amount: money(amount),
      })),
    }
  },
})

const getPromises = readTool({
  name: 'get_promises',
  title: 'Promises',
  description: `The person's weekly promises: the open one and how it is going, then those settled, newest first. For pay_debt, pay_in_all is what must be paid for the promised amount to come off the debt, because a card's new charges are paid first. "number_now" is set when something added since changed a settled promise's number; its result stays. ${UNTRUSTED}`,
  input: NOTHING,
  async run(caller) {
    const { ledger, promises, checkins, overview: o } = await loadWeek(caller)
    const settled = promises.filter((p) => p.result !== 'open').toSorted((a, b) => Date.parse(b.madeAt) - Date.parse(a.madeAt))
    return {
      open: o.promise && openPromiseView(o.promise, ledger),
      settled: settled.slice(0, MOST_SETTLED).map((p) => {
        const review = reviewedIn(p, checkins)
        const now = review?.finishedOn && review.finishedAt ? changedSince(p, ledger, { on: review.finishedOn, at: review.finishedAt }, neighboursOf(p, promises, checkins)) : null
        return { ...promiseView(p, ledger), result: p.result, actual: moneyOrNull(p.actual), decided_by: p.decidedBy, number_now: moneyOrNull(now) }
      }),
      more_settled: settled.length > MOST_SETTLED,
    }
  },
})

const getCashFlow = readTool({
  name: 'get_cash_flow',
  title: 'Money in and out',
  description:
    "Money in and out of everyday accounts and cards by month, newest first. Moves between the person's own accounts are left out. possible_transfers counts pairs that look like such moves and are still counted as money in and out, because the person hasn't said yet. Use the figures as given and never recompute them.",
  input: z.strictObject({ months: z.int().min(1).max(60).default(12).describe('How many of the latest months.') }),
  async run(caller, { months }) {
    const [{ ledger }, dismissed] = await Promise.all([loadBooks(caller), loadDismissals(caller.db)])
    const all = cashFlow(ledger)
    const pairs = transfersToSuggest(ledger, dismissed)
    return {
      months: all.slice(0, months).map((m) => ({
        month: m.month, money_in: money(m.moneyIn), money_out: money(m.moneyOut), difference: money(m.difference),
        possible_transfers: pairsInFlow(ledger, pairs, m.month).length,
      })),
      more: all.length > months,
    }
  },
})

const getNetWorthHistory = readTool({
  name: 'get_net_worth_history',
  title: 'Net worth over time',
  description:
    'Net worth (everything owned less everything owed) at each month end and today, oldest first. Use the figures as given and never recompute them.',
  input: z.strictObject({ points: z.int().min(1).max(120).default(24).describe('How many of the latest dates.') }),
  async run(caller, { points }) {
    const { ledger, today } = await loadBooks(caller)
    const all = netWorthHistory(ledger, today)
    return { history: all.slice(-points).map((p) => ({ date: p.date, net_worth: money(p.netWorth) })), more: all.length > points }
  },
})

export const READ_TOOLS = [
  getOverview, listAccounts, listTransactions, listJobs, getCheckin, getPromises, getCashFlow, getNetWorthHistory,
]
