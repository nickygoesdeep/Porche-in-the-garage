import type { SupabaseClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { loadAgentCall, loadAgentCalls, loadStanding, type AgentCall, type CallGroup } from '../../../data/agentLog.js'
import { LoadError } from '../../../data/loadLedger.js'

const PAGE = 20

export type AgentLog =
  | { kind: 'loading' }
  | { kind: 'failed' }
  /** `next` is where the following page starts, or null when all of it is here. */
  | { kind: 'ready'; calls: AgentCall[]; next: number | null; more: 'idle' | 'loading' | 'failed' }

type Ready = Extract<AgentLog, { kind: 'ready' }>

/** Newest first, each once, and every one of a group with that group as it was last read. */
function joined(calls: AgentCall[], more: AgentCall[], read: CallGroup[] = more.flatMap((c) => c.group ?? [])): AgentCall[] {
  const groups = new Map(read.map((g) => [g.id, g]))
  const known = new Set(calls.map((c) => c.id))
  return [...calls, ...more.filter((c) => !known.has(c.id))]
    .map((c) => ({ ...c, group: (c.group && groups.get(c.group.id)) ?? c.group }))
    .toSorted((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
}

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

  const shown = useRef<AgentLog>(state)
  useEffect(() => {
    shown.current = state
  }, [state])
  const shownCalls = () => (shown.current.kind === 'ready' ? shown.current.calls : [])

  /** Adds the next page. The answer is the first new one on it, or null if it didn't come. */
  async function showMore(): Promise<string | null> {
    if (state.kind !== 'ready' || state.next === null || state.more === 'loading') return null
    const turn = latest.current
    setState({ ...state, more: 'loading' })
    const update = (change: (now: Ready) => AgentLog) => {
      if (turn === latest.current) setState((now) => (now.kind === 'ready' ? change(now) : now))
    }
    try {
      const page = await loadAgentCalls(db, state.next, PAGE)
      update((now) => ({ kind: 'ready', calls: joined(now.calls, page.calls), next: page.next, more: 'idle' }))
      return page.calls[0]?.id ?? null
    } catch (error) {
      record(error)
      update((now) => ({ ...now, more: 'failed' }))
      return null
    }
  }

  /**
   * Reads one call, or those of a group, again after trying to undo it, and adds what was approved in it elsewhere since:
   * nothing can be undone here that wasn't shown. If that fails nothing on screen can be trusted, so it starts afresh.
   */
  async function recheck(at: string): Promise<void> {
    const own = shownCalls().filter((c) => c.id === at || c.group?.id === at)
    try {
      const standing = await loadStanding(db, own.map((c) => c.id))
      const known = new Set(own.flatMap((c) => [c.id, ...(c.group?.approved ?? [])]))
      const groups = [...standing.values()].flatMap(({ group }) => group ?? [])
      const added = new Set(groups.flatMap((g) => g.approved.filter((id) => !known.has(id) && !g.changedNothing.includes(id))))
      const news = (await Promise.all([...added].map((id) => loadAgentCall(db, id)))).filter((c) => c !== null)
      setState((now) =>
        now.kind !== 'ready' ? now : { ...now, calls: joined(now.calls.map((c) => ({ ...c, ...standing.get(c.id) })), news, groups) },
      )
    } catch (error) {
      record(error)
      await start()
    }
  }

  /**
   * Reads all that is on the page again, as far back as it goes, and what is new. That stays on screen until then, and for
   * good if this fails or `isCurrent` says that it came too late.
   */
  async function reload(isCurrent: () => boolean): Promise<void> {
    const now = shown.current
    if (now.kind === 'loading') return
    if (now.kind === 'failed') return start()
    const turn = latest.current
    try {
      let page = await loadAgentCalls(db, null, Math.max(PAGE, now.calls.length))
      // Newer ones may have taken the place of the last.
      while (page.next !== null && page.next > (now.next ?? 0)) {
        const rest = await loadAgentCalls(db, page.next, PAGE)
        page = { calls: joined(page.calls, rest.calls), next: rest.next }
      }
      if (turn === latest.current && isCurrent()) setState({ kind: 'ready', ...page, more: 'idle' })
    } catch (error) {
      record(error)
    }
  }

  useEffect(() => {
    void start()
    return () => {
      latest.current++
    }
  }, [start])
  return { state, start, showMore, recheck, reload }
}

/**
 * Loads the log again when the page comes back, as the ledger does: another app may have changed things while this was out
 * of sight. While `isHeld` it waits, and a load under way counts for nothing, so that nothing the person is in the middle of is lost.
 */
export function useComingBack(reload: (isCurrent: () => boolean) => Promise<void>, isHeld: boolean): void {
  /** How often it came back since the last load. */
  const [due, setDue] = useState(0)
  useEffect(() => {
    const listen = () => {
      if (document.visibilityState === 'visible') setDue((n) => n + 1)
    }
    document.addEventListener('visibilitychange', listen)
    return () => document.removeEventListener('visibilitychange', listen)
  }, [])
  useEffect(() => {
    if (due === 0 || isHeld) return
    let isCurrent = true
    void reload(() => isCurrent).then(() => {
      if (isCurrent) setDue(0)
    })
    return () => {
      isCurrent = false
    }
    // Once for each time, not again for every new `reload`.
  }, [due, isHeld])
}
