import type { Account, AccountKind, Job } from '../../../core/src/types.js'
import { SPENDABLE_KINDS, TRACKED_KINDS } from './accountFields.js'

const ACCOUNT_KINDS: AccountKind[] = [...SPENDABLE_KINDS, ...TRACKED_KINDS]
const JOB_KINDS: Job['kind'][] = ['bill', 'spending', 'goal', 'debt']

/** Everything loads in no useful order, so lists go by kind and then name. */
function inOrder<T extends { name: string; kind: K }, K>(rows: T[], kinds: K[]): T[] {
  return rows.toSorted((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || a.name.localeCompare(b.name))
}

export const accountsInOrder = (accounts: Account[]): Account[] => inOrder(accounts, ACCOUNT_KINDS)
export const jobsInOrder = (jobs: Job[]): Job[] => inOrder(jobs, JOB_KINDS)
