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

/**
 * Where a check-in was left. `answer` is there only when one was given: `saw` is the answer kept before it, as this
 * device last knew, and `maybe` those it has sent since without learning whether they were kept.
 */
export interface Place extends Pick<Checkin, 'dueDate' | 'step'> {
  answer?: { said: Checkin['said']; saw: Checkin['said']; maybe?: Checkin['said'][] }
}

/**
 * Keeps where the person is in a check-in that isn't finished, whether or not it was started before. An answer never
 * replaces one that this device hasn't seen: then nothing is kept, and it is refused with `changed_since`.
 */
export async function saveCheckinPlace(db: SupabaseClient, { dueDate, step, answer }: Place): Promise<void> {
  const place = { step, ...(answer && { said: answer.said }) }
  const change = async (): Promise<boolean> => {
    // Saying again what is there already is no conflict: the reply to an earlier try may have been lost.
    for (const there of answer ? new Set([answer.saw, ...(answer.maybe ?? []), answer.said]) : [undefined]) {
      const row = db.from('checkins').update(place).eq('due_date', dueDate)
      const { data, error } = await (there === undefined ? row : there === null ? row.is('said', null) : row.eq('said', there)).select('id')
      if (error) throw toWriteError(error)
      if (data.length > 0) return true
    }
    return false
  }
  if (await change()) return
  const { error } = await db.from('checkins').insert({ due_date: dueDate, started_at: new Date().toISOString(), ...place }).select('id')
  if (!error) return
  const refused = toWriteError(error)
  // It was there all along with another answer, or another device or an earlier try added it in between.
  if (refused.code !== 'duplicate') throw refused
  if (await change()) return
  const now = await db.from('checkins').select('finished_on').eq('due_date', dueDate)
  if (now.error) throw toWriteError(now.error)
  throw new WriteError(now.data[0]?.finished_on ? 'already_finished' : 'changed_since')
}
