import type { SupabaseClient } from '@supabase/supabase-js'
import type { Writes } from '../core/src/aiSuggestions.js'
import { readAll, requireAccess, type Row } from './loadLedger.js'
import { call } from './writes.js'

export type SuggestionKind = 'purchases' | 'sorting' | 'plan' | 'promise'
export type SuggestionState = 'waiting' | 'approved' | 'declined' | 'withdrawn' | 'undone'

/** What a connected AI would like to change. Nothing in it has happened unless the person approved it. */
export interface AiSuggestion {
  id: string
  clientId: string
  /** What the AI's app called itself then. */
  agent: string
  groupId: string
  groupTitle: string | null
  kind: SuggestionKind
  reason: string | null
  /** The changes, as the database tidied them. Null once declined or withdrawn. */
  content: unknown
  /** Tells whether the content is still what was on screen. */
  fingerprint: string | null
  state: SuggestionState
  createdAt: string
  decidedAt: string | null
}

export interface NewSuggestion {
  kind: SuggestionKind
  /** The same words on every suggestion of one piece of work. */
  group: string | null
  reason: string | null
  changes: object[]
}

const COLUMNS = 'id,client_id,client_name,group_id,group_title,kind,reason,content,fingerprint,state,created_at,decided_at'
/** As many ids as fit in one address. */
const IDS_AT_ONCE = 100

const toSuggestion = (r: Row): AiSuggestion => ({
  id: r.id,
  clientId: r.client_id,
  agent: r.client_name,
  groupId: r.group_id,
  groupTitle: r.group_title,
  kind: r.kind,
  reason: r.reason,
  content: r.content,
  fingerprint: r.fingerprint,
  state: r.state,
  createdAt: r.created_at,
  decidedAt: r.decided_at,
})

export interface Sent {
  id: string
  state: SuggestionState
  isNew: boolean
  /** False when the first one has another group or reason, which stay as they are. */
  hasSameWords: boolean
}

/** For an AI. The same `key` again returns the first one, in whatever state it is by then. */
export async function sendSuggestion(db: SupabaseClient, s: NewSuggestion, key: string): Promise<Sent> {
  const sent = await call<Row>(db, 'suggest', { p_kind: s.kind, p_group: s.group, p_reason: s.reason, p_changes: s.changes, p_key: key })
  return { id: sent.id, state: sent.state, isNew: sent.is_new, hasSameWords: sent.same_words }
}

/** For an AI: takes back one of its own that is not decided. */
export async function withdrawSuggestion(db: SupabaseClient, id: string): Promise<void> {
  await call(db, 'withdraw_suggestion', { p_id: id })
}

/** For the person. */
export async function declineSuggestion(db: SupabaseClient, id: string): Promise<void> {
  await call(db, 'decline_suggestion', { p_id: id })
}

/**
 * For the person: saves all of it or nothing. `mark` is `loadMark` from before the ledger that `writes` were worked out
 * from was loaded, and `fingerprint` is that of the suggestion then. If either has changed, it is refused with
 * `figures_changed` or `changed_since`. When no answer comes back it may have been saved: its state says which.
 */
export async function approveSuggestion(
  db: SupabaseClient, a: { id: string; fingerprint: string; mark: string; writes: Writes },
): Promise<void> {
  await call(db, 'approve_suggestion', { p_id: a.id, p_fingerprint: a.fingerprint, p_mark: a.mark, p_writes: a.writes })
}

/** In no order. */
async function load(db: SupabaseClient, only: { column: string; is: string | string[] }): Promise<AiSuggestion[]> {
  const rows = await readAll(db, 'ai_suggestions', COLUMNS, only)
  await requireAccess(db)
  return rows.map(toSuggestion)
}

const oldestFirst = (all: AiSuggestion[]) =>
  all.toSorted((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1))

/** What an AI already sent with this key, whatever became of it. */
export async function suggestionByKey(db: SupabaseClient, key: string): Promise<AiSuggestion | null> {
  return (await load(db, { column: 'key', is: key }))[0] ?? null
}

/** Those the person has still to decide, oldest first. */
export async function loadWaiting(db: SupabaseClient): Promise<AiSuggestion[]> {
  return oldestFirst(await load(db, { column: 'state', is: 'waiting' }))
}

/** These, as they are now, oldest first. One the caller may not see is left out. */
export async function loadSuggestions(db: SupabaseClient, ids: string[]): Promise<AiSuggestion[]> {
  const found: AiSuggestion[] = []
  for (let from = 0; from < ids.length; from += IDS_AT_ONCE) {
    found.push(...(await load(db, { column: 'id', is: ids.slice(from, from + IDS_AT_ONCE) })))
  }
  return oldestFirst(found)
}

export interface SuggestionPage {
  /** Those waiting first, and then the newest. */
  page: AiSuggestion[]
  total: number
  waiting: number
  hasMore: boolean
}

/** For an AI: its own, whatever became of them, from the one after `after` on. Null when that isn't one of its own. */
export async function loadPage(db: SupabaseClient, after: string | null, most: number): Promise<SuggestionPage | null> {
  const newest = (await readAll(db, 'ai_suggestions', 'id,state,created_at'))
    .toSorted((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : a.id < b.id ? 1 : -1))
  const isWaiting = (r: Row) => r.state === 'waiting'
  const waiting = newest.filter(isWaiting)
  const ids = [...waiting, ...newest.filter((r) => !isWaiting(r))].map((r) => r.id as string)
  const from = after === null ? 0 : ids.indexOf(after) + 1
  if (after !== null && from === 0) return null
  const wanted = ids.slice(from, from + most)
  const found = new Map((await loadSuggestions(db, wanted)).map((s) => [s.id, s]))
  return {
    page: wanted.flatMap((id) => found.get(id) ?? []), total: ids.length, waiting: waiting.length, hasMore: from + most < ids.length,
  }
}
