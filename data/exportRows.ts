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
  ai_suggestions: 'id',
  settled_keys: 'key',
} as const

export type ExportedTable = keyof typeof EXPORTED

/** The tables that `ledger_mark` covers. A test compares them with the function. */
export const MARKED: readonly ExportedTable[] = ['accounts', 'assignments', 'balance_snapshots', 'jobs', 'transaction_splits', 'transactions']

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
 * Every row the person owns in these tables, just as stored. All of it, from one moment, or an error. The ledger is marked
 * before and after, and the other tables are read twice, the second time only once every table was read. If anything changed
 * in between, it starts again.
 */
export async function exportRows<T extends ExportedTable = ExportedTable>(
  db: SupabaseClient,
  tables: readonly T[] = Object.keys(EXPORTED) as T[],
): Promise<Record<T, Row[]>> {
  const read = (table: T) => readAll(db, table, '*', undefined, EXPORTED[table])
  for (let tries = TRIES; tries > 0; tries--) {
    const before = await mark(db)
    const all = {} as Record<T, Row[]>
    for (const table of tables) all[table] = await read(table)
    let isSame = true
    for (const table of tables) {
      if (isSame && !MARKED.includes(table)) isSame = JSON.stringify(await read(table)) === JSON.stringify(all[table])
    }
    if (isSame && (await mark(db)) === before) return all
  }
  throw new LoadError('changed_while_loading')
}
