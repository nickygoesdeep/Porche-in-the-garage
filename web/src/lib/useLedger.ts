import type { SupabaseClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { loadLedger, LoadError } from '../../../data/loadLedger.js'
import { loadCheckins, loadProfile } from '../../../data/profile.js'
import { readCopy, writeCopy, type AppData } from './savedCopy.js'

/** `stale` data is an earlier load and read-only: `offline`, or the last load `failed`. */
export type LedgerState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; data: AppData; stale: 'offline' | 'failed' | null }

async function loadAll(db: SupabaseClient): Promise<AppData> {
  const [ledger, profile, checkins] = await Promise.all([loadLedger(db), loadProfile(db), loadCheckins(db)])
  return { ledger, profile, checkins, loadedAt: Date.now() }
}

/**
 * One person's data. `refresh` loads it again and never throws: when that fails, the last data stays on
 * screen marked stale. With nothing to show it is `failed`, which must never look like having no money.
 */
export function useLedger(db: SupabaseClient, userId: string): { state: LedgerState; refresh: () => Promise<void> } {
  const [state, setState] = useState<LedgerState>({ kind: 'loading' })
  const latest = useRef(0)

  const refresh = useCallback(async () => {
    const turn = ++latest.current
    // Read first, so that anyone else's copy is gone before this person sees anything.
    const copy = readCopy(userId)
    const showLast = (stale: 'offline' | 'failed') =>
      setState((now) => {
        if (now.kind === 'ready') return { ...now, stale }
        return copy ? { kind: 'ready', data: copy, stale } : { kind: 'failed' }
      })
    if (!navigator.onLine) showLast('offline')
    try {
      const data = await loadAll(db)
      if (turn !== latest.current) return
      writeCopy(userId, data)
      setState({ kind: 'ready', data, stale: null })
    } catch (error) {
      console.warn('load failed', error instanceof LoadError ? error.code : 'unexpected')
      if (turn === latest.current) showLast(navigator.onLine ? 'failed' : 'offline')
    }
  }, [db, userId])

  useEffect(() => {
    const goOffline = () => setState((now) => (now.kind === 'ready' ? { ...now, stale: 'offline' } : now))
    const goOnline = () => void refresh()
    void refresh()
    window.addEventListener('offline', goOffline)
    window.addEventListener('online', goOnline)
    return () => {
      // Whatever is still loading belongs to someone who has gone.
      latest.current++
      window.removeEventListener('offline', goOffline)
      window.removeEventListener('online', goOnline)
    }
  }, [refresh])

  return { state, refresh }
}
