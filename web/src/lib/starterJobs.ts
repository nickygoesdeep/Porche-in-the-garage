import { cutTo, MOST_NAME } from '../../../core/src/limits.js'
import { debtsWithoutJob } from '../../../core/src/shortfall.js'
import type { Job, Ledger } from '../../../core/src/types.js'

export interface StarterJob {
  /** Names it for good: adding the same starter twice finds the first one. */
  slug: string
  name: string
  kind: Job['kind']
  accountId: string | null
}

const starter = (slug: string, name: string, kind: Job['kind']): StarterJob => ({ slug, name, kind, accountId: null })

const COMMON: StarterJob[] = [
  starter('housing', 'Rent or mortgage', 'bill'),
  starter('phone', 'Phone', 'bill'),
  starter('electric', 'Electric', 'bill'),
  starter('internet', 'Internet', 'bill'),
  starter('insurance', 'Insurance', 'bill'),
  starter('groceries', 'Groceries', 'spending'),
  starter('dining', 'Dining', 'spending'),
  starter('transport', 'Gas and transport', 'spending'),
  starter('fun', 'Fun', 'spending'),
  starter('emergency', 'Emergency fund', 'goal'),
  starter('trip', 'Trip', 'goal'),
]

/** An account's own name can be as long as a job's, so this leaves room for the word after it. */
const shortened = (name: string) => cutTo(name, MOST_NAME - 15)

/** Jobs worth offering: the common ones, and one for each debt being paid over time. Those already there are left out. */
export function starterJobs(l: Ledger): StarterJob[] {
  const debts = debtsWithoutJob(l).map((a): StarterJob => ({
    slug: `debt-${a.id}`,
    name: `${shortened(a.name)} ${a.kind === 'card' ? 'debt' : 'payments'}`,
    kind: 'debt',
    accountId: a.id,
  }))
  return [...COMMON.filter((s) => !l.jobs.some((j) => j.name === s.name && j.kind === s.kind)), ...debts]
}
