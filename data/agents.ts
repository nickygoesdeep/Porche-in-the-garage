import type { SupabaseClient } from '@supabase/supabase-js'
import { accessNow, LoadError, readAll, requireAccess } from './loadLedger.js'
import { toWriteError, WriteError } from './writes.js'

export type Access = 'read' | 'suggest'

/** An AI that may read this person's money now. `name` is whatever the AI's app called itself. */
export interface Agent {
  clientId: string
  name: string
  access: Access
  connectedAt: string
  /** When the person last approved something from it, or it changed something itself, as some once could. */
  lastChangeAt: string | null
}

export async function loadAgents(db: SupabaseClient): Promise<Agent[]> {
  const rows = await readAll(db, 'agent_grants', 'id,client_id,client_name,access,created_at,revoked_at')
  const agents = await Promise.all(
    rows.filter((r) => r.revoked_at === null).map(async (r): Promise<Agent> => {
      const { data, error } = await db.from('agent_actions').select('created_at').eq('client_id', r.client_id).order('id', { ascending: false }).limit(1)
      if (error) throw new LoadError(error.code || 'network')
      return { clientId: r.client_id, name: r.client_name, access: accessNow(r.access), connectedAt: r.created_at, lastChangeAt: data[0]?.created_at ?? null }
    }),
  )
  // Without access there would seem to be none.
  await requireAccess(db)
  return agents.toSorted((a, b) => (a.connectedAt < b.connectedAt ? 1 : -1))
}

/** The database asks this table about every call an AI makes, so each of these counts from its next one. */
async function change(db: SupabaseClient, clientId: string, row: { access?: Access; client_name?: string; revoked_at?: string }): Promise<number> {
  const { data, error } = await db.from('agent_grants').update(row).eq('client_id', clientId).is('revoked_at', null).select('id')
  if (error) throw toWriteError(error)
  return data.length
}

export async function changeAccess(db: SupabaseClient, clientId: string, access: Access): Promise<void> {
  if ((await change(db, clientId, { access })) === 0) throw new WriteError('not_found')
}

/** Ends its access here. One that has none already is as asked. */
export async function disconnectAgent(db: SupabaseClient, clientId: string): Promise<void> {
  await change(db, clientId, { revoked_at: new Date().toISOString() })
}

/** Gives an AI this access, whether or not it had any. */
export async function connectAgent(db: SupabaseClient, { clientId, name, access }: { clientId: string; name: string; access: Access }): Promise<void> {
  const row = { client_name: name, access }
  if ((await change(db, clientId, row)) > 0) return
  const { error } = await db.from('agent_grants').insert({ client_id: clientId, ...row }).select('id')
  if (!error) return
  const refused = toWriteError(error)
  // Another tab connected it in between.
  if (refused.code !== 'duplicate') throw refused
  if ((await change(db, clientId, row)) === 0) throw refused
}
