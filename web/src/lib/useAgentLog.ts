import type { SupabaseClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { loadAgentCalls, loadStanding, type AgentCall } from '../../../data/agentLog.js'
import { LoadError } from '../../../data/loadLedger.js'

const PAGE = 20

export type AgentLog =
  | { kind: 'loading' }
  | { kind: 'failed' }
  /** `next` is where the following page starts, or null when all of it is here. */
  | { kind: 'ready'; calls: AgentCall[]; next: number | null; more: 'idle' | 'loading' | 'failed' }

const record = (error: unknown) => console.warn('could not load the AI log', error instanceof LoadError ? error.code : 'unexpected')

/** What AIs changed, newest first, a page at a time. */
export function useAgentLog(db: SupabaseClient) {
  const [state, setState] = useState<AgentLog>({ kind: 'loading' })
  const latest = useRef(0)

  const start = useCallback(async () => {
    const turn = ++latest.current
    setState({ kind: 'loading' })
    try {
      const page = await loadAgentCalls(db, null, PAGE)
      if (turn === latest.current) setState({ kind: 'ready', ...page, more: 'idle' })
    } catch (error) {
      record(error)
      if (turn === latest.current) setState({ kind: 'failed' })
    }
  }, [db])

  const calls = useRef<AgentCall[]>([])
  useEffect(() => {
    calls.current = state.kind === 'ready' ? state.calls : []
  }, [state])

  /** Adds the next page. The answer is the first new one on it, or null if it didn't come. */
  async function showMore(): Promise<string | null> {
    if (state.kind !== 'ready' || state.next === null || state.more === 'loading') return null
    const turn = latest.current
    setState({ ...state, more: 'loading' })
    const update = (change: (now: Extract<AgentLog, { kind: 'ready' }>) => AgentLog) => {
      if (turn === latest.current) setState((now) => (now.kind === 'ready' ? change(now) : now))
    }
    try {
      const page = await loadAgentCalls(db, state.next, PAGE)
      update((now) => ({ kind: 'ready', calls: [...now.calls, ...page.calls], next: page.next, more: 'idle' }))
      return page.calls[0]?.id ?? null
    } catch (error) {
      record(error)
      update((now) => ({ ...now, more: 'failed' }))
      return null
    }
  }

  /** Reads one call, or those of a group, again after trying to undo it. If that fails nothing on screen can be trusted, so it starts afresh. */
  async function recheck(at: string): Promise<void> {
    const ids = calls.current.filter((c) => c.id === at || c.group?.id === at).map((c) => c.id)
    try {
      const standing = await loadStanding(db, ids)
      const groups = new Map([...standing.values()].flatMap(({ group }) => (group ? [[group.id, group] as const] : [])))
      setState((now) =>
        now.kind !== 'ready' ? now : { ...now, calls: now.calls.map((c) => ({ ...c, group: (c.group && groups.get(c.group.id)) ?? c.group, ...standing.get(c.id) })) },
      )
    } catch (error) {
      record(error)
      await start()
    }
  }

  useEffect(() => {
    void start()
    return () => void latest.current++
  }, [start])
  return { state, start, showMore, recheck }
}
