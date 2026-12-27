import type { SupabaseClient } from '@supabase/supabase-js'
import type { Checkin } from '../core/src/checkin.js'
import { settlement, type Promise_, type Settled, type Settlement } from '../core/src/promises.js'
import { loadLedger } from './loadLedger.js'
import { call, WriteError } from './writes.js'

/** Stands for the person's whole ledger as it is now, and is different after any change to it. */
export const loadMark = (db: SupabaseClient): Promise<string> => call(db, 'ledger_mark', {})

/**
 * Works out again how a promise ended, from the ledger as it is now, and refuses with `figures_changed` unless that is
 * `shown`, the result on screen. `before` is the promise settled before it. The mark is read first, so a change during or after the load makes finishing refuse.
 */
export async function confirmSettlement(
  db: SupabaseClient,
  p: Promise_,
  today: string,
  said: Checkin['said'],
  shown: Settlement,
  before: Settled | null,
): Promise<Settlement & { mark: string }> {
  let mark: string
  let now: Settlement | null
  try {
    mark = await loadMark(db)
    now = settlement(p, await loadLedger(db), today, said, before)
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
export const saveCheckinPlace = (db: SupabaseClient, { dueDate, step, answer }: Place): Promise<void> =>
  call(db, 'keep_checkin_place', {
    p_due_date: dueDate,
    p_step: step,
    ...(answer && { p_said: answer.said, p_seen: [answer.saw, ...(answer.maybe ?? [])] }),
  })
