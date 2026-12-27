import type { SupabaseClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { settleWrite, type Outcome } from '../../../data/settle.js'
import { WriteError } from '../../../data/writes.js'
import { reopenedNews, type SaveNews } from './saveNews.js'
import { forgetUnsettled, keepUnsettled, readUnsettled } from './unsettled.js'

/**
 * One request that changes something. Most add something, and carry the key they are given so that the
 * database can say what became of them. `set` is for one that sets a value or removes something, where
 * doing it twice is the same as once; it has no key to ask about. `recheck` is for one that looks at the figures again
 * itself before it sends, and refuses if they are no longer the ones on screen: if they changed after that look, it is
 * made once more, as a new save with a key of its own.
 */
type Keyed = (key: string) => Promise<unknown>
export type Step = Keyed | { set: () => Promise<unknown> } | { recheck: Keyed }

export interface Writer {
  /** A save is running, or one is waiting to be settled. Nothing else in the ledger can be saved meanwhile. */
  saving: boolean
  /** Set while the outcome of a save can't be found out: `waiting` for another try, or `checking` now. */
  unconfirmed: 'waiting' | 'checking' | null
  /** What to say across the app about earlier saves. Bad news stays until dismissed, good news until the next save. */
  news: SaveNews[]
  announce: (item: SaveNews) => void
  dismiss: (id: string) => void
  /** Tries again to find out. */
  checkAgain: () => void
  /** Starts a save and returns how to end it, or null while another is still running. */
  start: () => (() => void) | null
  /**
   * Runs the steps in order. Throws a `WriteError` unless all are saved. `onWait` runs if one can't be
   * settled yet, and the answer is whether that happened.
   */
  write: (steps: Step[], onWait: () => void) => Promise<boolean>
}

const codeOf = (error: unknown) => (error instanceof WriteError ? error.code : 'failed')

function record(what: string, error: unknown) {
  console.warn(what, codeOf(error), error instanceof WriteError ? error.dbCode : 'unexpected')
}

/**
 * Every save goes through here, one at a time across all screens, since each is worked out from figures
 * the last one may change. Each request is sent once, under a key of its own. If no answer comes, the
 * database is asked what happened: either it was saved, or it is cancelled and can never be saved. Until
 * that is known nothing else can be saved, even if the app is closed and opened again.
 */
export function useWriter(db: SupabaseClient, userId: string, refresh: () => Promise<void>): Writer {
  // The ref answers at once: two presses can land before the screen is drawn again.
  const locked = useRef(false)
  const [saving, setSaving] = useState(false)
  const [unconfirmed, setUnconfirmed] = useState<Writer['unconfirmed']>(null)
  const [news, setNews] = useState<SaveNews[]>([])
  const wake = useRef<() => void>(() => undefined)
  const checkAgain = useCallback(() => wake.current(), [])
  const announce = useCallback((item: SaveNews) => setNews((now) => [...now, item]), [])
  const dismiss = useCallback((id: string) => setNews((now) => now.filter((n) => n.id !== id)), [])

  const start = useCallback(() => {
    if (locked.current) return null
    locked.current = true
    setSaving(true)
    setNews((now) => now.filter((n) => !n.isGood))
    return () => {
      locked.current = false
      setSaving(false)
    }
  }, [])

  /** Asks until there is an answer. `waited` is true if the first try got none. */
  const settle = useCallback(
    async (key: string, onWait: () => void): Promise<{ outcome: Outcome; waited: boolean }> => {
      for (let waited = false; ; waited = true) {
        try {
          const outcome = await settleWrite(db, key)
          forgetUnsettled(key)
          setUnconfirmed(null)
          return { outcome, waited }
        } catch (error) {
          record('could not settle a save', error)
        }
        onWait()
        const woken = new Promise<void>((resolve) => (wake.current = resolve))
        setUnconfirmed('waiting')
        await woken
        setUnconfirmed('checking')
      }
    },
    [db],
  )

  /** Sends one request and makes certain what became of it. The answer is whether that took a wait. */
  const send = useCallback(
    async (step: Step, onWait: () => void): Promise<boolean> => {
      if ('set' in step) {
        try {
          await step.set()
        } catch (error) {
          if (codeOf(error) !== 'failed') throw error
          record('a change got no answer', error)
          throw new WriteError('unconfirmed')
        }
        return false
      }
      if ('recheck' in step) {
        try {
          return await send(step.recheck, onWait)
        } catch (error) {
          // A definite refusal: nothing was saved under that key, and nothing can be.
          if (codeOf(error) !== 'figures_changed') throw error
          return send(step.recheck, onWait)
        }
      }
      const key = crypto.randomUUID()
      keepUnsettled(userId, key)
      try {
        await step(key)
        forgetUnsettled(key)
        return false
      } catch (error) {
        if (codeOf(error) !== 'failed') {
          forgetUnsettled(key)
          throw error
        }
        record('a save got no answer', error)
        const { outcome, waited } = await settle(key, onWait)
        if (outcome === 'cancelled') throw new WriteError('cancelled')
        return waited
      }
    },
    [userId, settle],
  )

  const write = useCallback(
    async (steps: Step[], onWait: () => void) => {
      let hasWaited = false
      for (const [i, step] of steps.entries()) {
        try {
          hasWaited = (await send(step, onWait)) || hasWaited
        } catch (error) {
          // What went before is saved, so no failure from here on may sound as if nothing was.
          throw i > 0 && error instanceof WriteError ? error.afterOthers() : error
        }
        // After a wait, the rest would be worked out from old figures.
        if (hasWaited && i < steps.length - 1) throw new WriteError('partly_saved')
      }
      return hasWaited
    },
    [send],
  )

  // The app was closed before it knew what became of these.
  useEffect(() => {
    const keys = readUnsettled(userId)
    const finish = keys.length > 0 && start()
    if (!finish) return
    const settleAll = async () => {
      const outcomes: Outcome[] = []
      for (const key of keys) outcomes.push((await settle(key, () => undefined)).outcome)
      await refresh()
      finish()
      announce(reopenedNews(outcomes))
    }
    void settleAll()
  }, [userId, start, settle, refresh, announce])

  useEffect(() => {
    const comeBack = () => {
      if (document.visibilityState === 'visible') checkAgain()
    }
    window.addEventListener('online', checkAgain)
    document.addEventListener('visibilitychange', comeBack)
    return () => {
      window.removeEventListener('online', checkAgain)
      document.removeEventListener('visibilitychange', comeBack)
    }
  }, [checkAgain])

  return { saving, unconfirmed, news, announce, dismiss, checkAgain, start, write }
}
