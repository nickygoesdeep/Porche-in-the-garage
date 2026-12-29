import type { SupabaseClient } from '@supabase/supabase-js'
import type { Row } from './loadLedger.js'
import { toWriteError, WriteError } from './writes.js'

/** Adds a row under `key`. The same key again returns the first row, or is refused if the details differ. */
export async function insertOnce(db: SupabaseClient, table: 'accounts' | 'jobs', row: Row, key: string): Promise<Row> {
  const { data, error } = await db.from(table).insert({ ...row, key }).select('*')
  if (!error) return firstRow(data)
  const refused = toWriteError(error)
  if (refused.code !== 'duplicate') throw refused

  const saved = await db.from(table).select('*').eq('key', key)
  if (saved.error) throw toWriteError(saved.error)
  const first = firstRow(saved.data)
  if (Object.entries(row).some(([column, value]) => first[column] !== value)) throw new WriteError('key_reused')
  return first
}

/** Row security hides rows the caller may not reach, so none means there is nothing there for them. */
export function firstRow(rows: Row[] | null): Row {
  const row = rows?.[0]
  if (!row) throw new WriteError('not_found')
  return row
}
