import type { SupabaseClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { loadAgents, type Agent } from '../../../data/agents.js'
import { LoadError } from '../../../data/loadLedger.js'
import { useApp } from './app.js'

/** An app with no access here whose sign-in Supabase still keeps. */
export interface OpenSignIn {
  clientId: string
  name: string
}

export type Agents = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; agents: Agent[]; openSignIns: OpenSignIn[] }

/** There is nothing to close: it was closed already, or connecting isn't switched on for this site at all. */
const NOTHING_THERE = ['oauth_consent_not_found', 'feature_disabled']

const record = (what: string, error: unknown) => console.warn(what, error instanceof Error ? error.name : 'unknown')

/** Every app Supabase would let sign in again. An extra: without it the list of AIs is still right, so a failure is only recorded. */
async function loadSignIns(auth: SupabaseClient['auth']): Promise<OpenSignIn[]> {
  try {
    const { data, error } = await auth.oauth.listGrants()
    if (!error) return data.map((g) => ({ clientId: g.client.id, name: g.client.name }))
    if (!NOTHING_THERE.includes(error.code ?? '')) record('could not list sign-ins of apps', error)
  } catch (error) {
    record('could not list sign-ins of apps', error)
  }
  return []
}

/** Ends an app's sign-in with Supabase, and every session it has. False when that isn't certain. */
export async function closeSignIn(auth: SupabaseClient['auth'], clientId: string): Promise<boolean> {
  try {
    const { error } = await auth.oauth.revokeGrant({ clientId })
    if (!error || NOTHING_THERE.includes(error.code ?? '')) return true
    record('could not end the sign-in of an app', error)
  } catch (error) {
    record('could not end the sign-in of an app', error)
  }
  return false
}

/** The connected AIs, loaded again whenever everything else is. Never kept on the device. A failed load is never an empty list. */
export function useAgents(): { state: Agents; reload: () => Promise<void> } {
  const { db, data } = useApp()
  const [state, setState] = useState<Agents>({ kind: 'loading' })
  const latest = useRef(0)
  const reload = useCallback(async () => {
    const turn = ++latest.current
    setState((now) => (now.kind === 'failed' ? { kind: 'loading' } : now))
    let next: Agents
    try {
      const [agents, signIns] = await Promise.all([loadAgents(db), loadSignIns(db.auth)])
      next = { kind: 'ready', agents, openSignIns: signIns.filter((s) => !agents.some((a) => a.clientId === s.clientId)) }
    } catch (error) {
      console.warn('could not load connected AIs', error instanceof LoadError ? error.code : 'unexpected')
      next = { kind: 'failed' }
    }
    if (turn === latest.current) setState(next)
  }, [db])
  useEffect(() => {
    void reload()
    return () => void latest.current++
  }, [reload, data.loadedAt])
  return { state, reload }
}
