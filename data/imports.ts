import type { SupabaseClient } from '@supabase/supabase-js'
import type { CsvMap } from '../core/src/csv.js'
import { LoadError, readAll, requireAccess } from './loadLedger.js'

/** One import that has not been undone. `key` is the one it was saved under. */
export interface ImportBatch {
  id: string
  accountId: string
  createdAt: string
  key: string | null
}

export async function loadImports(db: SupabaseClient): Promise<ImportBatch[]> {
  const rows = await readAll(db, 'import_batches', 'id,account_id,created_at,key')
  await requireAccess(db)
  return rows.map((r) => ({ id: r.id, accountId: r.account_id, createdAt: r.created_at, key: r.key }))
}

/** What reading a file for this account needs: the names of the rows already imported, and the columns used last time. */
export async function loadForImport(db: SupabaseClient, accountId: string): Promise<{ taken: Set<string>; map: CsvMap | null }> {
  const rows = await readAll(db, 'transactions', 'id,fingerprint', { column: 'account_id', is: accountId })
  const accounts = await readAll(db, 'accounts', 'id,csv_map', { column: 'id', is: accountId })
  // Without access both look empty, and every row of the file would look new.
  await requireAccess(db)
  if (!accounts[0]) throw new LoadError('changed_while_loading')
  return { taken: new Set(rows.flatMap((r) => r.fingerprint ?? [])), map: accounts[0].csv_map }
}
