import type { SupabaseClient } from '@supabase/supabase-js'
import { LoadError, requireAccess, type Row } from './loadLedger.js'

/** One row an AI added, changed or removed. `before` is null for a new row, `after` for a removed one. */
export interface AgentChange {
  table: string
  before: Row | null
  after: Row | null
}

/** Everything one call from an AI wrote, in order. It is undone as a whole or not at all. */
export interface AgentCall {
  id: string
  /** What the AI's app called itself then. */
  agent: string
  at: string
  undoneAt: string | null
  changes: AgentChange[]
}

const PAGE_SIZE = 200
const COLUMNS = 'id,call_id,client_name,table_name,before,after,created_at,undone_at'

/** Rows of one call, newest first. */
const toCall = (rows: Row[]): AgentCall => {
  const { call_id, client_name, created_at, undone_at } = rows[0]!
  return {
    id: call_id,
    agent: client_name,
    at: created_at,
    undoneAt: undone_at,
    changes: rows.map((r) => ({ table: r.table_name, before: r.before, after: r.after })).toReversed(),
  }
}

/**
 * At least `count` calls, newest first, unless there are no more. `before` is where the last page ended, and `next` is
 * where to go on from, or null at the end. One call's rows are always together, because the database lets one call write
 * at a time, so a call is whole once a row of another, or nothing, comes after it.
 */
export async function loadAgentCalls(db: SupabaseClient, before: number | null, count: number): Promise<{ calls: AgentCall[]; next: number | null }> {
  const whole: Row[][] = []
  let open: Row[] = []
  let last = before
  for (;;) {
    let query = db.from('agent_actions').select(COLUMNS).order('id', { ascending: false }).limit(PAGE_SIZE)
    if (last !== null) query = query.lt('id', last)
    const { data, error } = await query
    if (error) throw new LoadError(error.code || 'network')
    if (!Array.isArray(data)) throw new LoadError('no_data')
    for (const row of data as Row[]) {
      if (open.length > 0 && open[0]!.call_id !== row.call_id) {
        whole.push(open)
        open = []
      }
      open.push(row)
      last = row.id
    }
    const isEnd = data.length === 0
    if (isEnd && open.length > 0) whole.push(open)
    if (isEnd || whole.length >= count) {
      await requireAccess(db)
      return { calls: whole.map(toCall), next: isEnd ? null : whole.at(-1)!.at(-1)!.id }
    }
  }
}

/** One call as it is now, or null if there is none. */
export async function loadAgentCall(db: SupabaseClient, id: string): Promise<AgentCall | null> {
  const rows: Row[] = []
  for (;;) {
    let query = db.from('agent_actions').select(COLUMNS).eq('call_id', id).order('id', { ascending: false }).limit(PAGE_SIZE)
    const last = rows.at(-1)
    if (last) query = query.lt('id', last.id)
    const { data, error } = await query
    if (error) throw new LoadError(error.code || 'network')
    if (data.length === 0) break
    rows.push(...(data as Row[]))
  }
  await requireAccess(db)
  return rows.length > 0 ? toCall(rows) : null
}

/** As many ids as fit in one address. */
const IDS_AT_ONCE = 100

/** The number of the latest entry about each of these rows that the caller may see: for an AI, its own. Rows with none are left out. */
export async function loadLatestEntries(db: SupabaseClient, rowIds: string[]): Promise<Map<string, number>> {
  const latest = new Map<string, number>()
  for (let from = 0; from < rowIds.length; from += IDS_AT_ONCE) {
    const ids = rowIds.slice(from, from + IDS_AT_ONCE)
    for (let last: number | null = null; ; ) {
      let query = db.from('agent_actions').select('id,row_id').in('row_id', ids).order('id', { ascending: false }).limit(PAGE_SIZE)
      if (last !== null) query = query.lt('id', last)
      const { data, error } = await query
      if (error) throw new LoadError(error.code || 'network')
      if (data.length === 0) break
      for (const { id, row_id } of data as Row[]) if (!latest.has(row_id)) latest.set(row_id, id)
      last = data.at(-1)!.id as number
    }
  }
  await requireAccess(db)
  return latest
}

/** A row as an AI first added it, whatever has been changed since, or null if the caller's log doesn't have that. */
export async function loadAsAdded(db: SupabaseClient, rowId: string): Promise<Row | null> {
  const { data, error } = await db.from('agent_actions').select('after').eq('row_id', rowId).is('before', null).order('id').limit(1)
  if (error) throw new LoadError(error.code || 'network')
  return data[0]?.after ?? null
}
