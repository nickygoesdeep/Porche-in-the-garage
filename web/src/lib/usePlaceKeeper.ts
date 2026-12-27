import type { SupabaseClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { saveCheckinPlace, type Place } from '../../../data/checkins.js'
import { WriteError } from '../../../data/writes.js'
import { placeNews } from './saveNews.js'
import type { Writer } from './useWriter.js'

/**
 * Keeps where a check-in was left. It is only a bookmark, with no figures in it, so it runs beside the other saves:
 * nothing on screen waits for it, and no press is lost to it. The latest place waits here, not in the check-in, until it
 * can be sent, so leaving doesn't drop it. Each is sent once. One that fails is said, and moving on sends the next.
 */
export function usePlaceKeeper(db: SupabaseClient, canSave: boolean, refresh: () => Promise<void>, { announce, dismiss }: Writer): (place: Place) => void {
  const waiting = useRef<Place | null>(null)
  const isSending = useRef(false)
  const [turn, setTurn] = useState(0)

  const keep = useCallback((place: Place) => {
    const before = waiting.current
    waiting.current = before?.dueDate === place.dueDate ? { ...before, ...place } : place
    setTurn((n) => n + 1)
  }, [])

  useEffect(() => {
    const place = waiting.current
    if (!canSave || isSending.current || !place) return
    waiting.current = null
    isSending.current = true
    const send = async () => {
      dismiss(placeNews().id)
      try {
        await saveCheckinPlace(db, place)
      } catch (error) {
        const code = error instanceof WriteError ? error.code : 'failed'
        // Finished meanwhile, here or on another device, so there is no place left to keep.
        if (code !== 'already_finished') {
          console.warn('place not kept', code)
          announce(placeNews())
        }
      }
      if (!waiting.current) await refresh()
      isSending.current = false
      setTurn((n) => n + 1)
    }
    void send()
  }, [db, canSave, turn, refresh, announce, dismiss])

  return keep
}
