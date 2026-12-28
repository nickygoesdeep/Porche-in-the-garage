import type { SupabaseClient } from '@supabase/supabase-js'
import { ruleFor, type Rule } from '../core/src/review.js'
import { readAll, requireAccess } from './loadLedger.js'
import { toWriteError } from './writes.js'

/** Every merchant rule. Access is checked last, because without it there also seem to be none. */
export async function loadRules(db: SupabaseClient): Promise<Rule[]> {
  const rows = await readAll(db, 'merchant_rules', 'id,merchant,job_id')
  await requireAccess(db)
  return rows.map((r) => ({ id: r.id, merchant: r.merchant, jobId: r.job_id }))
}

/** From now on this merchant's imported rows start with this job. Doing it twice changes nothing more. */
export async function setRule(db: SupabaseClient, { merchant, jobId }: Omit<Rule, 'id'>): Promise<void> {
  const existing = ruleFor(await loadRules(db), merchant)
  const table = db.from('merchant_rules')
  const { error } = existing
    ? await table.update({ job_id: jobId }).eq('id', existing.id)
    : await table.insert({ merchant, job_id: jobId })
  if (error) throw toWriteError(error)
}

/** Forgets a rule. Rows already imported keep their jobs. */
export async function removeRule(db: SupabaseClient, id: string): Promise<void> {
  const { error } = await db.from('merchant_rules').delete().eq('id', id)
  if (error) throw toWriteError(error)
}
