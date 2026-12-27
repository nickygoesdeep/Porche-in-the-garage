import type { SupabaseClient } from '@supabase/supabase-js'
import type { Checkin } from '../core/src/checkin.js'
import { settlement, type Promise_, type Settlement } from '../core/src/promises.js'
import { loadLedger } from './loadLedger.js'
import { call, toWriteError, WriteError } from './writes.js'

/** Stands for the person's whole ledger as it is now, and is different after any change to it. */
export const loadMark = (db: SupabaseClient): Promise<string> => call(db, 'ledger_mark', {})

/**
 * Works out again how a promise ended, from the ledger as it is now, and refuses with `figures_changed` unless that is
 * `shown`, the result on screen. The mark is read first, so a change during or after the load makes finishing refuse.
 */
export async function confirmSettlement(
  db: SupabaseClient,
  p: Promise_,
  today: string,
  said: Checkin['said'],
  shown: Settlement,
): Promise<Settlement & { mark: string }> {
  let mark: string
  let now: Settlement | null
  try {
    mark = await loadMark(db)
    now = settlement(p, await loadLedger(db), today, said)
  } catch (error) {
    // Nothing has been sent yet, so it is certain that nothing was saved.
    console.warn('could not check a result', error instanceof Error ? error.name : 'unknown')
    throw new WriteError('cancelled')
  }
  if (now?.result !== shown.result || now.actual !== shown.actual || now.decidedBy !== shown.decidedBy) throw new WriteError('figures_changed')
  return { ...now, mark }
}

/** `said` is given only by the device it was answered on. Without it, an answer already kept stays. */
export type Place = Pick<Checkin, 'dueDate' | 'step'> & Partial<Pick<Checkin, 'said'>>

/** Keeps where the person is in a check-in that isn't finished, whether or not it was started before. */
export async function saveCheckinPlace(db: SupabaseClient, p: Place): Promise<void> {
  const place = { step: p.step, ...(p.said !== undefined && { said: p.said }) }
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
