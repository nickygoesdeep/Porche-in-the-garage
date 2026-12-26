import { formatDay } from './dates.js'
import { jobAvailable, summary } from './ledger.js'
import { formatCents } from './money.js'
import { isDueSoon, isSpread, nextDue, shortfall } from './shortfall.js'
import type { Cents, Job, Ledger } from './types.js'

/**
 * A move the user can accept, edit or skip; null is "no job yet". `freeUsed` is how much of the
 * free money it takes: nothing when covering overspending, which has already been taken out.
 */
export interface Suggestion {
  fromJobId: string | null
  toJobId: string | null
  amount: Cents
  freeUsed: Cents
  reason: string
}

type Compare = (a: Job, b: Job) => number

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

/** Sorts by the given rule, then by name and id so the same jobs always come out the same way. */
const ordered = (jobs: Job[], compare: Compare = () => 0): Job[] =>
  jobs.toSorted((a, b) => compare(a, b) || compareText(a.name, b.name) || compareText(a.id, b.id))

/** The ledger as it would be with the suggestion accepted. */
function accept(l: Ledger, { fromJobId, toJobId, amount }: Suggestion, today: string): Ledger {
  return { ...l, assignments: [...l.assignments, { id: '', fromJobId, toJobId, amount, date: today, createdAt: '' }] }
}

const aprOf = (job: Job, l: Ledger): number | null => l.accounts.find((a) => a.id === job.accountId)?.apr ?? null

function reasonFor(job: Job, short: Cents, l: Ledger, today: string): string {
  const { name, kind } = job
  const amount = formatCents(short)
  const due = nextDue(job, l, today)
  if (kind === 'spending') return `${name} is ${amount} short this month`
  const day = due && formatDay(due, today)
  if (kind === 'bill' && due) {
    if (isSpread(job, due, today)) return `${name} is due ${day}. Set aside ${amount} this month`
    return `${name} ${due < today ? 'was' : 'is'} due ${day} and is ${amount} short`
  }
  if (kind === 'debt') {
    if (day) return `${name} needs ${amount} this month to be paid off by ${day}`
    const apr = aprOf(job, l)
    return `${name} has ${amount} left${apr === null ? '' : ` at ${apr}% APR`}`
  }
  return day ? `${name} needs ${amount} this month to be ready by ${day}` : `${name} is ${amount} from its target`
}

/** Jobs that need money, most pressing first: groups 2 to 5 of the design's suggestion order. */
function inNeed(l: Ledger, today: string): Job[] {
  const short = new Map(l.jobs.map((j) => [j.id, shortfall(j, l, today)]))
  const due = new Map(l.jobs.map((j) => [j.id, nextDue(j, l, today)]))
  const shortOf = (j: Job): Cents => short.get(j.id) ?? 0
  const dueOf = (j: Job): string => due.get(j.id) ?? ''
  const byDate: Compare = (a, b) => compareText(dueOf(a), dueOf(b))
  // A debt with no rate entered comes after every debt that has one.
  const byRate: Compare = (a, b) => (aprOf(b, l) ?? -1) - (aprOf(a, l) ?? -1)

  const jobs = l.jobs.filter((j) => shortOf(j) > 0)
  const billSoon = (j: Job) => j.kind === 'bill' && isDueSoon(dueOf(j), today)
  const undated = (kind: Job['kind']) => jobs.filter((j) => j.kind === kind && !dueOf(j))
  return [
    ...ordered(jobs.filter(billSoon), byDate),
    ...ordered(jobs.filter((j) => j.kind === 'spending'), (a, b) => shortOf(b) - shortOf(a)),
    ...ordered(jobs.filter((j) => dueOf(j) && !billSoon(j)), byDate),
    ...ordered(undated('debt'), byRate),
    ...ordered(undated('goal'), (a, b) => shortOf(a) - shortOf(b)),
  ]
}

/** Which jobs could give money back when more is assigned than exists. */
function takeBack(l: Ledger, today: string): Suggestion[] {
  const missing = 0 - summary(l).noJobYet
  const ofKind = (kind: Job['kind']) => l.jobs.filter((j) => j.kind === kind)
  const latestFirst =
    (undated: string): Compare =>
    (a, b) =>
      compareText(nextDue(b, l, today) ?? undated, nextDue(a, l, today) ?? undated)
  const givers = [
    ...ordered(ofKind('goal'), latestFirst('')),
    ...ordered(ofKind('debt')),
    ...ordered(ofKind('spending')),
    // A bill with nothing left to pay needs its money least, so it goes before the other bills.
    ...ordered(ofKind('bill'), latestFirst('9999-12-31')),
  ]

  const suggestions: Suggestion[] = []
  let gap = missing
  for (const job of givers) {
    const amount = Math.min(gap, jobAvailable(l, job.id))
    if (amount <= 0) continue
    gap -= amount
    const reason = `You've assigned ${formatCents(missing)} more than you have. ${job.name} can give back ${formatCents(amount)}`
    suggestions.push({ fromJobId: job.id, toJobId: null, amount, freeUsed: 0, reason })
  }
  return suggestions
}

/** What to do with free money, in the design's fixed order. Nothing is assigned until the user accepts. */
export function suggest(l: Ledger, today: string): Suggestion[] {
  if (summary(l).noJobYet < 0) return takeBack(l, today)

  const suggestions: Suggestion[] = []
  // Each suggestion counts as accepted before the next is worked out, so nothing is counted twice.
  let current = l
  const add = (job: Job, amount: Cents, freeUsed: Cents, reason: string) => {
    const suggestion: Suggestion = { fromJobId: null, toJobId: job.id, amount, freeUsed, reason }
    suggestions.push(suggestion)
    current = accept(current, suggestion, today)
  }

  const gapOf = (j: Job): Cents => 0 - jobAvailable(l, j.id)
  for (const job of ordered(l.jobs.filter((j) => gapOf(j) > 0), (a, b) => gapOf(b) - gapOf(a))) {
    add(job, gapOf(job), 0, `${job.name} is overspent by ${formatCents(gapOf(job))}`)
  }
  for (const job of inNeed(current, today)) {
    const short = shortfall(job, current, today)
    const amount = Math.min(short, summary(current).noJobYet)
    if (amount <= 0) break
    add(job, amount, amount, reasonFor(job, short, current, today))
  }
  return suggestions
}
