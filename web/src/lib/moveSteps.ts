import type { SupabaseClient } from '@supabase/supabase-js'
import { withFigures, type Move } from '../../../core/src/ledger.js'
import type { Ledger } from '../../../core/src/types.js'
import { assignMoney } from '../../../data/writes.js'
import type { Step } from './useWriter.js'

/**
 * Every assignment the app makes goes through here. `l` is what is on screen: each move is saved only if its
 * two ends still hold what they show, counting the moves before it as made.
 */
export const moveSteps = (db: SupabaseClient, l: Ledger, moves: Move[], today: string): Step[] =>
  withFigures(l, moves).map((move) => (key: string) => assignMoney(db, { ...move, date: today, key }))

/** Whether one button for all of them is offered. With one move, its own row does the same. */
export const offersAll = (moves: Move[]): boolean => moves.length > 1
