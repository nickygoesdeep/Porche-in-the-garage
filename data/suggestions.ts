import type { SupabaseClient } from '@supabase/supabase-js'
import type { Dismissal } from '../core/src/review.js'
import { readAll, requireAccess } from './loadLedger.js'
import { toWriteError } from './writes.js'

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
