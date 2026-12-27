import type { SupabaseClient } from '@supabase/supabase-js'
import type { Job } from '../core/src/types.js'
import { firstRow, insertOnce } from './insertOnce.js'
import { toJob } from './loadLedger.js'
import { toWriteError } from './writes.js'

export type NewJob = Pick<Job, 'name' | 'kind' | 'target' | 'dueDate' | 'repeat' | 'accountId'>

/** Adds a job. The same `key` again returns the first one. */
export async function addJob(db: SupabaseClient, j: NewJob, key: string): Promise<Job> {
  const row = {
    name: j.name,
    kind: j.kind,
    target: j.target,
    due_date: j.dueDate,
    repeat: j.repeat,
    account_id: j.accountId,
  }
  return toJob(await insertOnce(db, 'jobs', row, key))
}

/** Deletes a job that has never held or spent money. */
export async function removeJob(db: SupabaseClient, id: string): Promise<void> {
  const { data, error } = await db.from('jobs').delete().eq('id', id).select('id')
  if (error) throw toWriteError(error)
  firstRow(data)
}
