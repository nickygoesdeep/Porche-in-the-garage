import { addDays, daysBetween, firstOfNextMonth, formatDay } from './dates.js'
import { jobAvailable } from './ledger.js'
import { formatCents } from './money.js'
import type { Promise_ } from './promises.js'
import { outstanding, shortfall, spentFrom } from './shortfall.js'
import { needNow } from './suggest.js'
import type { Cents, Job, Ledger } from './types.js'

/** The kinds the app can measure. */
type Kind = Exclude<Promise_['kind'], 'own_words'>

/** A promise to offer, with why. Nothing is promised until the user says so. */
export interface PromiseIdea {
  kind: Kind
  targetId: string
  amount: Cents
  reason: string
}

const RECENT_DAYS = 28
const LIMITS_OFFERED = 2
/** How long a goal with no date is spread over. */
const WEEKS_TO_A_GOAL = 10

/** An easy number no bigger than this one: whole fives, then whole dollars, then cents. */
function roundDown(cents: Cents): Cents {
  const step = cents >= 2500 ? 500 : cents >= 100 ? 100 : 1
  return Math.floor(cents / step) * step
}

const weeks = (count: number): string => (count === 1 ? '1 week' : `${count} weeks`)

/** What a promise of this kind can be about: cards and loans still owed on, or jobs. */
export function promiseTargets(l: Ledger, kind: Promise_['kind']): { id: string; name: string }[] {
  if (kind === 'own_words') return []
  if (kind === 'pay_debt') return l.accounts.filter((a) => !a.archived && owedOver(l, a.id) > 0)
  return l.jobs.filter((j) => !j.archived && (kind === 'limit' ? j.kind === 'spending' : j.kind === 'goal' || j.kind === 'bill'))
}

/** What is being paid off on a card or loan. Zero for any other account. */
function owedOver(l: Ledger, accountId: string): Cents {
  const account = l.accounts.find((a) => a.id === accountId)
  return account?.kind === 'card' || account?.kind === 'loan' ? outstanding({ accountId }, l) : 0
}

/** The largest amount a promise can be for: what is left to pay off, or null when there is no such end. */
export const mostToPromise = (l: Ledger, kind: Promise_['kind'], targetId: string): Cents | null =>
  kind === 'pay_debt' ? owedOver(l, targetId) : null

function debtIdea(l: Ledger, accountId: string): Omit<PromiseIdea, 'kind' | 'targetId'> | null {
  const job = l.jobs.find((j) => !j.archived && j.kind === 'debt' && j.accountId === accountId)
  const setAside = job ? jobAvailable(l, job.id) : 0
  const amount = Math.min(setAside, owedOver(l, accountId))
  return job && amount > 0 ? { amount, reason: `${job.name} has ${formatCents(setAside)} set aside for it.` } : null
}

function limitIdea(l: Ledger, job: Job, today: string): Omit<PromiseIdea, 'kind' | 'targetId'> | null {
  const left = jobAvailable(l, job.id)
  const nextMonth = firstOfNextMonth(today)
  const days = daysBetween(today, nextMonth)
  const amount = roundDown(days <= 7 ? left : Math.floor((left * 7) / days))
  if (amount <= 0) return null
  const has = `${job.name} has ${formatCents(left)} to last until ${formatDay(nextMonth, today)}.`
  return { amount, reason: days <= 7 ? has : `${has} This is an even share for one week.` }
}

function goalIdea(l: Ledger, job: Job, today: string): Omit<PromiseIdea, 'kind' | 'targetId'> | null {
  if (job.target === null) return null
  // Buying what a goal with a date was for is progress, as in `shortfall`.
  const gap = job.target - jobAvailable(l, job.id) - (job.dueDate === null ? 0 : spentFrom(l, job.id))
  if (gap <= 0) return null
  const from = `${job.name} is ${formatCents(gap)} from its target`
  if (job.dueDate !== null && job.dueDate > today) {
    const count = Math.floor(daysBetween(today, job.dueDate) / 7)
    const day = formatDay(job.dueDate, today)
    if (count === 0) return { amount: gap, reason: `${from}, and ${day} is less than a week away.` }
    return { amount: Math.ceil(gap / count), reason: `${from}. This is an even share of the ${weeks(count)} until ${day}.` }
  }
  const amount = roundDown(Math.ceil(gap / WEEKS_TO_A_GOAL))
  return { amount, reason: `${from}. ${formatCents(amount)} a week gets there in ${weeks(Math.ceil(gap / amount))}.` }
}

/** An amount for one kind of promise about one thing, or null when there is nothing to go by. */
export function ideasFor(l: Ledger, today: string, kind: Kind, targetId: string): PromiseIdea | null {
  if (!promiseTargets(l, kind).some((t) => t.id === targetId)) return null
  const job = l.jobs.find((j) => j.id === targetId)
  let idea: Omit<PromiseIdea, 'kind' | 'targetId'> | null = null
  if (kind === 'pay_debt') idea = debtIdea(l, targetId)
  else if (job && kind === 'limit') idea = limitIdea(l, job, today)
  else if (job?.kind === 'goal') idea = goalIdea(l, job, today)
  else if (job) {
    const needs = needNow(job, l, today)
    idea = needs === null ? null : { amount: shortfall(job, l, today), reason: `${needs}.` }
  }
  return idea && { kind, targetId, ...idea }
}

/** Net spending from a job in the last four weeks. */
function spentLately(l: Ledger, jobId: string, today: string): Cents {
  const from = addDays(today, -RECENT_DAYS)
  const splits = l.txns.filter((t) => t.counted && t.date >= from && t.date <= today).flatMap((t) => t.splits)
  return splits.reduce((sum, s) => (s.jobId === jobId ? sum - s.amount : sum), 0)
}

/** Promises worth making this week: debts with money ready, then what is spent on most, then the nearest goal. */
export function promiseIdeas(l: Ledger, today: string): PromiseIdea[] {
  const ideas = (kind: Kind) =>
    promiseTargets(l, kind).flatMap((t) => {
      const idea = ideasFor(l, today, kind, t.id)
      return idea ? [idea] : []
    })
  const debts = ideas('pay_debt').toSorted((a, b) => b.amount - a.amount)
  const limits = ideas('limit')
    .map((idea) => ({ idea, spent: spentLately(l, idea.targetId, today) }))
    .filter(({ spent }) => spent > 0)
    .toSorted((a, b) => b.spent - a.spent)
    .slice(0, LIMITS_OFFERED)
    .map(({ idea }) => idea)
  const goals = ideas('save').filter((i) => l.jobs.some((j) => j.id === i.targetId && j.kind === 'goal'))
  return [...debts, ...limits, ...goals.toSorted((a, b) => a.amount - b.amount).slice(0, 1)]
}

/** A gentler version of a missed promise, or null when there isn't one. `actual` is what the app counted. */
export function smallerPromise(p: Promise_, actual: Cents, l: Ledger): PromiseIdea | null {
  const { kind, targetId, amount: before } = p
  if (kind === 'own_words' || targetId === null || before === null) return null
  if (!promiseTargets(l, kind).some((t) => t.id === targetId)) return null
  if (kind === 'limit') {
    // Halfway to what was spent, as an easy number if one fits.
    const middle = Math.ceil((before + actual) / 2)
    const easy = Math.ceil(middle / 500) * 500
    const amount = easy < actual ? easy : middle
    if (amount <= before || amount >= actual) return null
    const reason = `Gentler than ${formatCents(before)}, and still under the ${formatCents(actual)} you spent.`
    return { kind, targetId, amount, reason }
  }
  const managed = roundDown(actual > 0 && actual < before ? actual : Math.floor(before / 2))
  const amount = kind === 'pay_debt' ? Math.min(managed, owedOver(l, targetId)) : managed
  return amount > 0 ? { kind, targetId, amount, reason: `Smaller than the ${formatCents(before)} before.` } : null
}
