import type { SupabaseClient } from '@supabase/supabase-js'
import type { Checkin } from '../core/src/checkin.js'
import { toWriteError } from './writes.js'

/** Keeps where the person is in a check-in that isn't finished, whether or not it was started before. */
export async function saveCheckinPlace(db: SupabaseClient, p: Pick<Checkin, 'dueDate' | 'step' | 'said'>): Promise<void> {
  const place = { step: p.step, said: p.said }
  const change = () => db.from('checkins').update(place).eq('due_date', p.dueDate).select('id')
  const changed = await change()
  if (changed.error) throw toWriteError(changed.error)
  if (changed.data.length > 0) return
  const started = { due_date: p.dueDate, started_at: new Date().toISOString(), ...place }
  const added = await db.from('checkins').insert(started).select('id')
  if (!added.error) return
  const refused = toWriteError(added.error)
  // Another device, or an earlier try whose reply was lost, added it in between.
  if (refused.code !== 'duplicate') throw refused
  const again = await change()
  if (again.error) throw toWriteError(again.error)
}
