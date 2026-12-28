import { jobsInOrder } from '../../../core/src/listOrder.js'
import { jobStanding } from '../../../core/src/standing.js'
import type { Job, Ledger } from '../../../core/src/types.js'

const MOST = 6

/** The jobs under the map on a wide Home: those that need something first, then the smallest, which the map hides. */
export function homeTiles(l: Ledger, today: string): Job[] {
  const jobs = jobsInOrder(l.jobs.filter((j) => !j.archived)).map((job) => ({ job, s: jobStanding(job, l, today) }))
  const needs = ({ s }: (typeof jobs)[number]) => s.overspent || s.state === 'short' || s.state === 'overdue'
  const chosen = jobs.toSorted((a, b) => Number(needs(b)) - Number(needs(a)) || a.s.available - b.s.available).slice(0, MOST)
  return jobs.filter((j) => chosen.includes(j)).map(({ job }) => job)
}
