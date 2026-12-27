import { firstOfNextMonth, formatDay, monthName } from './dates.js'
import { afterMove, jobAvailable, missingMoney, summary } from './ledger.js'
import { formatCents } from './money.js'
import { isDueSoon, isNextMonthSoon, isSpread, nextDue, nextMonthShortfall, shortfall } from './shortfall.js'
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

const byName: Compare = (a, b) => compareText(a.name, b.name) || compareText(a.id, b.id)

/** Sorts by the given rule, then by name and id so the same jobs always come out the same way. */
const ordered = (jobs: Job[], compare: Compare = () => 0): Job[] => jobs.toSorted((a, b) => compare(a, b) || byName(a, b))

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
  if (due && due < today) return `${name} was due ${day} and still needs ${amount}`
  if (kind === 'debt') {
    if (day) return `${name} needs ${amount} this month to be paid off by ${day}`
    const apr = aprOf(job, l)
    return `${name} needs ${amount} more to be paid off${apr === null ? '' : `, at ${apr}% APR`}`
  }
  return day ? `${name} needs ${amount} this month to be ready by ${day}` : `${name} is ${amount} from its target`
}

/** What a job needs now, in the words a suggestion would use, or null when it needs nothing. */
export function needNow(job: Job, l: Ledger, today: string): string | null {
  const short = shortfall(job, l, today)
  return short > 0 ? reasonFor(job, short, l, today) : null
}

interface Need {
  job: Job
  due: string | null
  short: Cents
  reason: string
}
type Group = (l: Ledger, today: string) => Need[]

/** The jobs a group is for that are short now, in the group's order. */
const shortNow =
  (fits: (job: Job, due: string | null, today: string) => boolean, compare: (a: Need, b: Need, l: Ledger) => number): Group =>
  (l, today) =>
    l.jobs
      .map((job) => ({ job, due: nextDue(job, l, today), short: shortfall(job, l, today) }))
      .filter(({ job, due, short }) => short > 0 && fits(job, due, today))
      .map((need) => ({ ...need, reason: reasonFor(need.job, need.short, l, today) }))
      .toSorted((a, b) => compare(a, b, l) || byName(a.job, b.job))

const shortNextMonth: Group = (l, today) =>
  l.jobs
    .map((job) => ({ job, due: null, short: nextMonthShortfall(job, l, today) }))
    .filter(({ short }) => short > 0)
    .map((need) => ({
      ...need,
      reason: `${need.job.name} needs ${formatCents(need.short)} for ${monthName(firstOfNextMonth(today))}`,
    }))
    .toSorted((a, b) => largestFirst(a, b) || byName(a.job, b.job))

const byDate = (a: Need, b: Need): number => compareText(a.due ?? '', b.due ?? '')
const largestFirst = (a: Need, b: Need): number => b.short - a.short
/** A debt with no rate entered comes after every debt that has one. */
const highestRateFirst = (a: Need, b: Need, l: Ledger): number => (aprOf(b.job, l) ?? -1) - (aprOf(a.job, l) ?? -1)

/** A bill due in the first two weeks of next month, once that month is close: it comes before that month's spending. */
const isEarlyNextMonth = (job: Job, due: string | null, today: string): boolean =>
  job.kind === 'bill' && due !== null && isNextMonthSoon(today) && isDueSoon(due, firstOfNextMonth(today))

/**
 * Who gets free money once overspending is covered, most pressing first. Each group is worked out
 * after the ones before it were dealt with, so a job already looked after is no longer short.
 */
const GROUPS: Group[] = [
  shortNow((job, due, today) => job.kind === 'bill' && due !== null && isDueSoon(due, today), byDate),
  shortNow((job) => job.kind === 'spending', largestFirst),
  shortNow(isEarlyNextMonth, byDate),
  shortNextMonth,
  shortNow((_job, due) => due !== null, byDate),
  shortNow((job) => job.kind === 'debt', highestRateFirst),
  shortNow((job) => job.kind === 'goal', (a, b) => a.short - b.short),
]

/** The whole gap, in words. "Assigned" only when the jobs really hold that much. */
export function missingWords(l: Ledger): string {
  const { total, short } = missingMoney(l)
  return short > 0 ? `You're ${formatCents(total)} short` : `You've assigned ${formatCents(total)} more than you have`
}

/** Which jobs could give money back when more is assigned than exists. */
function takeBack(l: Ledger, today: string): Suggestion[] {
  const words = missingWords(l)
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
  let gap = missingMoney(l).total
  for (const job of givers) {
    const amount = Math.min(gap, jobAvailable(l, job.id))
    if (amount <= 0) continue
    gap -= amount
    const reason = `${words}. ${job.name} can give back ${formatCents(amount)}`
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
    current = afterMove(current, suggestion, today)
  }

  const gapOf = (j: Job): Cents => 0 - jobAvailable(l, j.id)
  for (const job of ordered(l.jobs.filter((j) => gapOf(j) > 0), (a, b) => gapOf(b) - gapOf(a))) {
    add(job, gapOf(job), 0, `${job.name} is overspent by ${formatCents(gapOf(job))}`)
  }
  for (const group of GROUPS) {
    for (const { job, short, reason } of group(current, today)) {
      const amount = Math.min(short, summary(current).noJobYet)
      if (amount <= 0) return suggestions
      add(job, amount, amount, reason)
    }
  }
  return suggestions
}
