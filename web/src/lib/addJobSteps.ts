import type { SupabaseClient } from '@supabase/supabase-js'
import type { Ledger } from '../../../core/src/types.js'
import { updateAccount } from '../../../data/accounts.js'
import { addJob, type NewJob } from '../../../data/jobs.js'
import { aprOf } from './jobFields.js'
import type { Step } from './useWriter.js'

/** Adds a job. A debt's interest rate goes first, so that a failure after it leaves the job still to add. */
export function addJobSteps(db: SupabaseClient, l: Ledger, { value, apr }: { value: NewJob; apr?: number | null }): Step[] {
  const { accountId } = value
  const add: Step = (key) => addJob(db, value, key)
  if (accountId === null || apr === undefined || apr === aprOf(l, accountId)) return [add]
  return [{ set: () => updateAccount(db, accountId, { apr }) }, add]
}
