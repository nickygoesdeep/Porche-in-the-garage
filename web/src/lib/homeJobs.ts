import { jobsInOrder } from '../../../core/src/listOrder.js'
import { jobStanding, type State } from '../../../core/src/standing.js'
import type { Job, Ledger } from '../../../core/src/types.js'

const MOST_BILLS = 3
/** Up to this many jobs are all listed on a desktop. */
const MOST_WHOLE = 8
/** A list of only some of them is filled up to this. */
const FEWEST = 6

/**
 * The jobs that Home lists. On a phone `attention`: every overspent one, archived too, and the first bills that are late
 * or short. Or `nextBills` when there are none. On a desktop `wide`, which is all of them unless `isPart`.
 */
export function homeJobs(l: Ledger, today: string): { attention: Job[]; nextBills: Job[]; wide: Job[]; isPart: boolean } {
  const all = jobsInOrder(l.jobs).map((job) => ({ job, s: jobStanding(job, l, today) }))
  const open = all.filter(({ job }) => !job.archived)
  const overspent = all.filter(({ s }) => s.overspent).toSorted((a, b) => a.s.available - b.s.available)
  const bills = open
    .filter(({ job, s }) => job.kind === 'bill' && s.due !== null && !s.overspent)
    .toSorted((a, b) => (a.s.due! < b.s.due! ? -1 : a.s.due! > b.s.due! ? 1 : 0))
  const inState = (...states: State[]) => bills.filter(({ s }) => states.includes(s.state))

  const attention = [...overspent, ...inState('overdue', 'short').slice(0, MOST_BILLS)]
  const isPart = open.length > MOST_WHOLE
  const first = [...overspent, ...inState('overdue'), ...inState('short', 'ready').slice(0, MOST_BILLS)]
  const needs = ({ s }: (typeof all)[number]) => s.state === 'short' || s.state === 'overdue'
  // Those that need something, then the smallest, which the map hides.
  const others = open
    .filter((j) => !first.includes(j))
    .toSorted((a, b) => Number(needs(b)) - Number(needs(a)) || a.s.available - b.s.available)
    .slice(0, Math.max(0, FEWEST - first.length))
  const wide = isPart ? [...first, ...others] : [...open, ...overspent.filter(({ job }) => job.archived)]
  const jobsOf = (list: typeof all) => list.map(({ job }) => job)
  return { attention: jobsOf(attention), nextBills: attention.length > 0 ? [] : jobsOf(bills.slice(0, MOST_BILLS)), wide: jobsOf(wide), isPart }
}
