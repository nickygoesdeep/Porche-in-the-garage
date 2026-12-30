import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { nextDue } from '../../core/src/shortfall.js'
import type { Job, Ledger, Txn } from '../../core/src/types.js'
import { loadLatestEntries } from '../../data/agentLog.js'
import type { Books } from './books.js'

export const digest = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const short = (value: unknown): string => digest(value).slice(0, 16)

const stateOf = (t: Txn) => [
  t.date, t.amount, t.description, t.merchant, t.confirmed, t.counted, t.debtPortion, t.transferId, t.adjustment,
  t.splits.map((s) => `${s.jobId} ${s.amount}`).toSorted(),
]

/**
 * One word for how a row is now, which an AI hands back to suggest a change to it. The latest change to the row that came
 * from this AI is part of it. Without that, a call sent again after the person undid the first would find the row as it
 * was seen, and suggest it again.
 */
export async function txnVersions(db: SupabaseClient, txns: Txn[]): Promise<Map<string, string>> {
  const latest = await loadLatestEntries(db, txns.map((t) => t.id))
  return new Map(txns.map((t) => [t.id, short([stateOf(t), latest.get(t.id) ?? null])]))
}

const jobState = (j: Job, l: Ledger, today: string) => [
  j.name, j.target, j.dueDate, j.repeat, j.archived, j.paidThrough, j.paymentsAfter, nextDue(j, l, today),
]

/** The same for jobs. A bill's next due date is part of it, because that is the date an AI is shown and may suggest changing. */
export async function jobVersions(db: SupabaseClient, jobs: Job[], { ledger, today }: Books): Promise<Map<string, string>> {
  const latest = await loadLatestEntries(db, jobs.map((j) => j.id))
  return new Map(jobs.map((j) => [j.id, short([jobState(j, ledger, today), latest.get(j.id) ?? null])]))
}
