import type { SupabaseClient } from '@supabase/supabase-js'
import { LoadError, readAll, requireAccess, type Row } from './loadLedger.js'

/** One row an AI added, changed or removed. `before` is null for a new row, `after` for a removed one. */
export interface AgentChange {
  table: string
  before: Row | null
  after: Row | null
}

/** The piece of work that an approved suggestion was part of. */
export interface CallGroup {
  id: string
  title: string | null
  /** Those in it that are approved and not undone, by call, the last approved first. One that changed nothing has no entries in the log. */
  approved: string[]
}

/** Everything one call from an AI wrote, in order. It is undone as a whole or not at all. */
export interface AgentCall {
  id: string
  /** What the AI's app called itself then. */
  agent: string
  at: string
  undoneAt: string | null
  /** Null for a change that an AI made itself, before it could only suggest. */
  group: CallGroup | null
  changes: AgentChange[]
}

const PAGE_SIZE = 200
const COLUMNS = 'id,call_id,client_name,table_name,before,after,created_at,undone_at'

/** As many ids as fit in one address. */
const IDS_AT_ONCE = 100

async function readFor(db: SupabaseClient, table: string, columns: string, column: string, ids: string[]): Promise<Row[]> {
  const found: Row[] = []
  for (let from = 0; from < ids.length; from += IDS_AT_ONCE) {
    found.push(...(await readAll(db, table, columns, { column, is: ids.slice(from, from + IDS_AT_ONCE) })))
  }
  return found
}

/** The group of each of these calls. One with no suggestion is left out. */
async function loadGroups(db: SupabaseClient, callIds: string[]): Promise<Map<string, CallGroup>> {
  const own = await readFor(db, 'ai_suggestions', 'id,group_id,group_title', 'id', callIds)
  const groups = new Map(own.map((r): [string, CallGroup] => [r.group_id, { id: r.group_id, title: r.group_title, approved: [] }]))
  const all = await readFor(db, 'ai_suggestions', 'id,group_id,state,decided_at', 'group_id', [...groups.keys()])
  const lastFirst = all.filter((r) => r.state === 'approved').toSorted((a, b) => (a.decided_at < b.decided_at ? 1 : a.decided_at > b.decided_at ? -1 : 0))
  for (const r of lastFirst) groups.get(r.group_id)!.approved.push(r.id)
  return new Map(own.map((r) => [r.id, groups.get(r.group_id)!]))
}

/** Whether each of these calls is undone, and its group, as they are now. */
export async function loadStanding(db: SupabaseClient, callIds: string[]): Promise<Map<string, Pick<AgentCall, 'undoneAt' | 'group'>>> {
  const rows = await readFor(db, 'agent_actions', 'id,call_id,undone_at', 'call_id', callIds)
  const groups = await loadGroups(db, callIds)
  await requireAccess(db)
  return new Map(rows.map((r) => [r.call_id, { undoneAt: r.undone_at, group: groups.get(r.call_id) ?? null }]))
}

/** Whether a call is undone. It asks the suggestion first, because one that changed nothing has no entries. */
export async function isUndone(db: SupabaseClient, callId: string): Promise<boolean> {
  const [suggestion] = await readFor(db, 'ai_suggestions', 'id,state', 'id', [callId])
  if (suggestion) return suggestion.state === 'undone'
  const { data, error } = await db.from('agent_actions').select('undone_at').eq('call_id', callId).order('id').limit(1)
  if (error) throw new LoadError(error.code || 'network')
  if (data.length === 0) throw new LoadError('no_data')
  return (data[0] as Row).undone_at !== null
}

/** Rows of one call, newest first. */
const toCall = (rows: Row[], groups: Map<string, CallGroup>): AgentCall => {
  const { call_id, client_name, created_at, undone_at } = rows[0]!
  return {
    id: call_id,
    agent: client_name,
    at: created_at,
    undoneAt: undone_at,
    group: groups.get(call_id) ?? null,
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
      const groups = await loadGroups(db, whole.map((rows) => rows[0]!.call_id))
      await requireAccess(db)
      return { calls: whole.map((rows) => toCall(rows, groups)), next: isEnd ? null : whole.at(-1)!.at(-1)!.id }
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
  const groups = await loadGroups(db, [id])
  await requireAccess(db)
  return rows.length > 0 ? toCall(rows, groups) : null
}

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
