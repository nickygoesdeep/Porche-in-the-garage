import type { SupabaseClient } from '@supabase/supabase-js'
import { loadMark } from './checkins.js'
import { LoadError, readAll, type Row } from './loadLedger.js'

/** Every table with rows that belong to a person, and the column that tells its rows apart. A test finds one left out. */
export const EXPORTED = {
  profiles: 'user_id',
  accounts: 'id',
  balance_snapshots: 'id',
  jobs: 'id',
  assignments: 'id',
  import_batches: 'id',
  transactions: 'id',
  transaction_splits: 'id',
  merchant_rules: 'id',
  dismissed_suggestions: 'id',
  checkins: 'id',
  promises: 'id',
  agent_grants: 'id',
  agent_actions: 'id',
  settled_keys: 'key',
} as const

export type ExportedTable = keyof typeof EXPORTED

const TRIES = 3

async function mark(db: SupabaseClient): Promise<string> {
  try {
    return await loadMark(db)
  } catch {
    // It also refuses anyone but the person, for whom every table would look empty.
    throw new LoadError('no_mark')
  }
}

/**
 * Every row the person owns in these tables, just as stored. All of it, from one moment, or an error: the ledger is marked
 * before and after, and if it changed in between, it is read again.
 */
export async function exportRows<T extends ExportedTable = ExportedTable>(
  db: SupabaseClient,
  tables: readonly T[] = Object.keys(EXPORTED) as T[],
): Promise<Record<T, Row[]>> {
  for (let tries = TRIES; tries > 0; tries--) {
    const before = await mark(db)
    const all = {} as Record<T, Row[]>
    for (const table of tables) all[table] = await readAll(db, table, '*', undefined, EXPORTED[table])
    if ((await mark(db)) === before) return all
  }
  throw new LoadError('changed_while_loading')
}
