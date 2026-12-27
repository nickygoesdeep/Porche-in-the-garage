import type { SupabaseClient } from '@supabase/supabase-js'
import { toWriteError, WriteError } from './writes.js'

export type Outcome = 'saved' | 'cancelled'

/**
 * Finds out what became of a write that never got its answer. If it was saved, says so. If not, it is
 * `cancelled`: should it still arrive, it is refused. Asking again gives the same answer.
 */
export async function settleWrite(db: SupabaseClient, key: string): Promise<Outcome> {
  const { data, error } = await db.rpc('settle_write', { p_key: key })
  if (error) throw toWriteError(error)
  if (data !== 'saved' && data !== 'cancelled') throw new WriteError('failed')
  return data
}
