import type { SupabaseClient } from '@supabase/supabase-js'
import type { Dismissal } from '../core/src/review.js'
import { readAll, requireAccess } from './loadLedger.js'
import type { NewJob } from './jobs.js'
import { call, toWriteError } from './writes.js'

/** Every suggestion the person turned down. */
export async function loadDismissals(db: SupabaseClient): Promise<Dismissal[]> {
  const rows = await readAll(db, 'dismissed_suggestions', 'id,kind,about,amount')
  await requireAccess(db)
  return rows.map((r) => ({ kind: r.kind, about: r.about, amount: r.amount }))
}

/** Turns a suggestion down for good. Doing it twice changes nothing more. */
export async function dismiss(db: SupabaseClient, { kind, about, amount }: Dismissal): Promise<void> {
  const { error } = await db.from('dismissed_suggestions').insert({ kind, about, amount })
  if (!error) return
  const refused = toWriteError(error)
  if (refused.code !== 'duplicate') throw refused
}

export interface AcceptedBill {
  /** The bill as the person wants it, which may differ from what was suggested. */
  job: NewJob
  /** The suggestion this answers: `repeatDismissal` in core. */
  suggestion: Dismissal
  /** The merchant whose imports start with this bill from now on, or null for no rule. */
  rule: string | null
}

/**
 * Makes a repeating payment a bill, together with the answer to its suggestion and any rule. A suggestion that has
 * an answer already is refused with `already_answered`. The same `key` again returns the first bill's id.
 */
export function acceptBill(db: SupabaseClient, { job, suggestion, rule }: AcceptedBill, key: string): Promise<string> {
  return call(db, 'accept_bill', {
    p_name: job.name,
    p_target: job.target,
    p_due_date: job.dueDate,
    p_repeat: job.repeat,
    p_about: suggestion.about,
    p_suggested: suggestion.amount,
    p_rule: rule,
    p_key: key,
  })
}
