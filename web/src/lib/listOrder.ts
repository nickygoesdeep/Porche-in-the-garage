import type { Account, AccountKind, Job } from '../../../core/src/types.js'
import { SPENDABLE_KINDS, TRACKED_KINDS } from './accountFields.js'

const ACCOUNT_KINDS: AccountKind[] = [...SPENDABLE_KINDS, ...TRACKED_KINDS]
/** How jobs are grouped wherever they are listed. */
export const JOB_GROUPS: { name: string; kinds: Job['kind'][] }[] = [
  { name: 'Bills', kinds: ['bill'] },
  { name: 'Spending', kinds: ['spending'] },
  { name: 'Goals and debt', kinds: ['goal', 'debt'] },
]
const JOB_KINDS = JOB_GROUPS.flatMap((g) => g.kinds)

/** Everything loads in no useful order, so lists go by kind and then name. */
function inOrder<T extends { name: string; kind: K }, K>(rows: T[], kinds: K[]): T[] {
  return rows.toSorted((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || a.name.localeCompare(b.name))
}

export const accountsInOrder = (accounts: Account[]): Account[] => inOrder(accounts, ACCOUNT_KINDS)
export const jobsInOrder = (jobs: Job[]): Job[] => inOrder(jobs, JOB_KINDS)
