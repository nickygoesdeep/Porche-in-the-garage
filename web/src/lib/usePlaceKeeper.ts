import type { SupabaseClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { saveCheckinPlace, type Place } from '../../../data/checkins.js'
import { WriteError } from '../../../data/writes.js'
import { placeNews } from './saveNews.js'
import type { Writer } from './useWriter.js'

export interface PlaceKeeper {
  /** Keeps where a check-in was left, as soon as that can be saved. Nothing waits for it. */
  keep: (place: Place) => void
  /** Where it was left on this device, until the loaded data says so too. */
  left: (dueDate: string) => Place | null
}

/**
 * Keeps where a check-in was left. It is only a bookmark, with no figures in it, so it runs beside the other saves:
 * nothing on screen waits for it, and no press is lost to it. The latest place waits here, not in the check-in, until it
 * can be sent, so leaving doesn't drop it. Each is sent once. One that fails is said, and moving on sends the next.
 */
export function usePlaceKeeper(db: SupabaseClient, canSave: boolean, refresh: () => Promise<void>, { announce, dismiss }: Writer): PlaceKeeper {
  const waiting = useRef<Place | null>(null)
  const latest = useRef<Place | null>(null)
  const isSending = useRef(false)
  const [turn, setTurn] = useState(0)

  const keep = useCallback((place: Place) => {
    const joined = (before: Place | null) => (before?.dueDate === place.dueDate ? { ...before, ...place } : place)
    waiting.current = joined(waiting.current)
    latest.current = joined(latest.current)
    setTurn((n) => n + 1)
  }, [])
  const left = useCallback((dueDate: string) => (latest.current?.dueDate === dueDate ? latest.current : null), [])

  useEffect(() => {
    const place = waiting.current
    if (!canSave || isSending.current || !place) return
    waiting.current = null
    isSending.current = true
    const send = async () => {
      let isDone = true
      dismiss(placeNews().id)
      try {
        await saveCheckinPlace(db, place)
      } catch (error) {
        const code = error instanceof WriteError ? error.code : 'failed'
        // Finished meanwhile, here or on another device, so there is no place left to keep.
        if (code !== 'already_finished') {
          console.warn('place not kept', code)
          announce(placeNews())
          isDone = false
        }
      }
      if (!waiting.current) await refresh()
      // Something kept during the load isn't in it.
      if (isDone && !waiting.current) latest.current = null
      isSending.current = false
      setTurn((n) => n + 1)
    }
    void send()
  }, [db, canSave, turn, refresh, announce, dismiss])

  return useMemo(() => ({ keep, left }), [keep, left])
}
