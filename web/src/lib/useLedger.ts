import type { SupabaseClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { loadWaiting } from '../../../data/aiSuggestions.js'
import { loadImports } from '../../../data/imports.js'
import { loadLedger, LoadError } from '../../../data/loadLedger.js'
import { loadCheckins, loadProfile } from '../../../data/profile.js'
import { loadPromises } from '../../../data/promises.js'
import { loadRules } from '../../../data/rules.js'
import { loadDismissals } from '../../../data/suggestions.js'
import { readCopy, writeCopy, type AppData } from './savedCopy.js'

/** How long to wait before a reload in the background is tried again. */
const TRY_AGAIN_MS = 2_000
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** `stale` data is an earlier load and read-only: `offline`, or the last load `failed`. */
export type LedgerState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; data: AppData; stale: 'offline' | 'failed' | null }

async function loadAll(db: SupabaseClient): Promise<AppData> {
  const [ledger, profile, checkins, promises, rules, imports, dismissed, suggestions] = await Promise.all([
    loadLedger(db), loadProfile(db), loadCheckins(db), loadPromises(db), loadRules(db), loadImports(db), loadDismissals(db), loadWaiting(db),
  ])
  return { ledger, profile, checkins, promises, rules, imports, dismissed, suggestions, loadedAt: Date.now() }
}

/**
 * One person's data. `refresh` loads it again and never throws: when that fails, the last data stays on
 * screen marked stale. With nothing to show it is `failed`, which must never look like having no money.
 */
export function useLedger(db: SupabaseClient, userId: string): { state: LedgerState; refresh: () => Promise<void> } {
  const [state, setState] = useState<LedgerState>({ kind: 'loading' })
  const latest = useRef(0)
  const newest = useRef<Promise<void>>(Promise.resolve())

  const load = useCallback(async (tries: number) => {
    const turn = ++latest.current
    // Read first, so that anyone else's copy is gone before this person sees anything.
    const copy = readCopy(userId)
    const showLast = (stale: 'offline' | 'failed') =>
      setState((now) => {
        if (now.kind === 'ready') return { ...now, stale }
        return copy ? { kind: 'ready', data: copy, stale } : { kind: 'failed' }
      })
    if (!navigator.onLine) showLast('offline')
    for (let left = tries - 1; ; left--) {
      try {
        const data = await loadAll(db)
        if (turn !== latest.current) return
        writeCopy(userId, data)
        return setState({ kind: 'ready', data, stale: null })
      } catch (error) {
        console.warn('load failed', error instanceof LoadError ? error.code : 'unexpected')
      }
      if (turn !== latest.current) return
      if (left <= 0 || !navigator.onLine) return showLast(navigator.onLine ? 'failed' : 'offline')
      await wait(TRY_AGAIN_MS)
      if (turn !== latest.current) return
    }
  }, [db, userId])

  const reload = useCallback(async (tries: number) => {
    let awaited = load(tries)
    newest.current = awaited
    await awaited
    // A load that was overtaken shows nothing, so wait for the one that will.
    while (newest.current !== awaited) {
      awaited = newest.current
      await awaited
    }
  }, [load])
  const refresh = useCallback(() => reload(1), [reload])

  useEffect(() => {
    const goOffline = () => setState((now) => (now.kind === 'ready' ? { ...now, stale: 'offline' } : now))
    const goOnline = () => void refresh()
    // Someone else, or another app of theirs, may have changed things while this was out of sight. A phone's
    // connection often takes a moment to wake up, so one failure doesn't yet stop them changing anything.
    const comeBack = () => {
      if (document.visibilityState === 'visible') void reload(2)
    }
    void refresh()
    window.addEventListener('offline', goOffline)
    window.addEventListener('online', goOnline)
    document.addEventListener('visibilitychange', comeBack)
    return () => {
      // Whatever is still loading belongs to someone who has gone.
      latest.current++
      window.removeEventListener('offline', goOffline)
      window.removeEventListener('online', goOnline)
      document.removeEventListener('visibilitychange', comeBack)
    }
  }, [refresh, reload])

  return { state, refresh }
}
