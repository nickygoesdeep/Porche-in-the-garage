import type { SupabaseClient } from '@supabase/supabase-js'
import type { Cents } from '../core/src/types.js'
import type { Row } from './loadLedger.js'
import { call } from './writes.js'

/**
 * Something from this call that the person has changed since, or that is in use. `canPutBack` is false when only keeping
 * it is possible. The rows are whole, as the database has them, and a purchase's parts are in its `splits`:
 * `{ job_id, amount }[]`.
 */
export interface Conflict {
  table: 'transactions' | 'jobs' | 'promises'
  id: string
  /** As the call left it. Where the log doesn't say, as it is now. */
  leftAs: Row
  now: Row
  canPutBack: boolean
  /** An added purchase that they checked, or set the old-balance part of, and changed in no other way. */
  isOnlyChecked: boolean
}

/** What the person decided about a conflict. `now` is the conflict's own, untouched: what was on screen. */
export type Choice = Pick<Conflict, 'table' | 'id' | 'now'> & { keep: boolean }

/** What has to be decided before this call can be undone. None once it is undone. */
export async function loadConflicts(db: SupabaseClient, callId: string): Promise<Conflict[]> {
  const found = await call<Row[]>(db, 'undo_conflicts', { p_call_id: callId })
  return found.map((r) => ({ table: r.table, id: r.id, leftAs: r.left_as, now: r.now, canPutBack: r.can_put_back, isOnlyChecked: r.is_only_checked }))
}

/**
 * Undoes one approved suggestion, or one direct change by an AI: everything in it but what the person keeps, or nothing.
 * It takes one choice for each conflict there is by then. If any is missing, or is about something that has changed again,
 * it is refused with `changed_since`.
 *
 * Null means that it is undone. An amount means that nothing is: undoing would leave the jobs with that much more than there
 * is, so the person has to say yes to it first. `agreed` is the amount they said yes to, and any other is asked about again.
 */
export async function undoCall(db: SupabaseClient, callId: string, choices: Choice[], agreed: Cents = 0): Promise<Cents | null> {
  return call<Cents | null>(db, 'undo_agent_action', {
    p_call_id: callId,
    p_choices: choices.map(({ table, id, now, keep }) => ({ table, id, now, keep })),
    p_short: agreed,
  })
}
