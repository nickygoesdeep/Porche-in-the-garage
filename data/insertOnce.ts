import type { SupabaseClient } from '@supabase/supabase-js'
import { LoadError, type Row } from './loadLedger.js'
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

/**
 * What an AI's call added under this key, as it is now, or null if the key is new. Refused with `cancelled` when what it
 * added has since been undone or deleted, before anything else about the call is judged.
 */
export async function rowByKey(db: SupabaseClient, table: 'jobs' | 'assignments' | 'promises', key: string): Promise<Row | null> {
  const { data, error } = await db.from(table).select('*').eq('key', key)
  if (error) throw new LoadError(error.code || 'network')
  if (data.length === 0) await refuseUsed(db, key)
  return data[0] ?? null
}

/** The same for a call that adds many rows, each under the key and its number: whether any is still there. */
export async function hasRowsOf(db: SupabaseClient, key: string): Promise<boolean> {
  const { data, error } = await db.from('transactions').select('id').like('key', `${key}#%`).limit(1)
  if (error) throw new LoadError(error.code || 'network')
  if (data.length === 0) await refuseUsed(db, key)
  return data.length > 0
}

async function refuseUsed(db: SupabaseClient, key: string): Promise<void> {
  const { data, error } = await db.from('settled_keys').select('key').eq('key', key)
  if (error) throw new LoadError(error.code || 'network')
  if (data.length > 0) throw new WriteError('cancelled')
}
