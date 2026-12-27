import { jobAvailable, summary } from '../../../core/src/ledger.js'
import { formatCents } from '../../../core/src/money.js'
import type { Cents, Job, Ledger } from '../../../core/src/types.js'
import type { BlockItem } from './blockLayout.js'

/** With no money at all this is false: it would be praise for nothing. */
export const everyDollarHasAJob = (l: Ledger): boolean => summary(l).noJobYet === 0 && holdsMoney(l)

export const holdsMoney = (l: Ledger): boolean => l.jobs.some((j) => jobAvailable(l, j.id) > 0)

/** The one line that says where the money stands. */
export function freeMoneyTitle(l: Ledger): string {
  const { noJobYet } = summary(l)
  if (noJobYet > 0) return `${formatCents(noJobYet)} has no job yet`
  if (noJobYet < 0 && !holdsMoney(l)) return `You're ${formatCents(-noJobYet)} short`
  if (noJobYet < 0) return `You've assigned ${formatCents(-noJobYet)} more than you have`
  return everyDollarHasAJob(l) ? 'Every dollar has a job' : 'No money to give a job yet'
}

/** What the money map draws: each job holding money, and the money without one. Overspent jobs come apart. */
export function moneyBlocks(l: Ledger): { items: BlockItem[]; overspent: { job: Job; by: Cents }[] } {
  const jobs = l.jobs.map((job) => ({ job, available: jobAvailable(l, job.id) }))
  const { noJobYet } = summary(l)
  const held = jobs
    .filter(({ available }) => available > 0)
    .map(({ job, available }): BlockItem => ({ id: job.id, label: job.name, amount: available, kind: job.kind }))
  return {
    items: noJobYet > 0 ? [...held, { id: 'free', label: 'No job yet', amount: noJobYet, kind: 'free' }] : held,
    overspent: jobs.filter(({ available }) => available < 0).map(({ job, available }) => ({ job, by: -available })),
  }
}
