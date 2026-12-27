import type { SupabaseClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Checkin } from '../../../core/src/checkin.js'
import { saveCheckinPlace, type Place } from '../../../data/checkins.js'
import { WriteError } from '../../../data/writes.js'
import { answerNews, placeNews } from './saveNews.js'
import type { Writer } from './useWriter.js'

export interface PlaceKeeper {
  /** Keeps where a check-in was left, as soon as that can be saved. Nothing waits for it. */
  keep: (place: Pick<Place, 'dueDate' | 'step'> & { said?: Checkin['said'] }) => void
  /** Where it was left on this device, until the loaded data has it, or has something else instead. */
  left: Place | null
}

/** One place after another. An answer still goes against the value that was seen before the first. */
function join(before: Place | null, place: Place): Place {
  if (before?.dueDate !== place.dueDate) return place
  const answer = place.answer && before.answer ? { said: place.answer.said, saw: before.answer.saw } : (place.answer ?? before.answer)
  return { dueDate: place.dueDate, step: place.step, ...(answer && { answer }) }
}

/**
 * Keeps where a check-in was left. It is only a bookmark, with no figures in it, so it runs beside the other saves:
 * nothing on screen waits for it, and no press is lost to it. The latest place waits here, not in the check-in, until it
 * can be sent, so leaving doesn't drop it. Each is sent once. One that fails is said, and goes along with the next, unless
 * by then something else was kept on another device. `checkins` are the ones last loaded: a new list for every load.
 */
export function usePlaceKeeper(
  db: SupabaseClient,
  checkins: Checkin[] | null,
  canSave: boolean,
  refresh: () => Promise<void>,
  { announce, dismiss }: Writer,
): PlaceKeeper {
  const waiting = useRef<Place | null>(null)
  const inFlight = useRef<Place | null>(null)
  /** What became of the last ones is certain, but not loaded yet. `kept` is what was saved, null for nothing. */
  const settled = useRef<{ since: Checkin[] | null; kept: Place | null } | null>(null)
  /** The last one failed, when `saved` was what the database had. */
  const failed = useRef<{ place: Place; saved: string } | null>(null)
  const isSending = useRef(false)
  const loaded = useRef(checkins)
  const [left, setLeft] = useState<Place | null>(null)
  const [turn, setTurn] = useState(0)

  /** The step and answer in the database for this check-in, as far as this device knows. */
  const savedFor = useCallback((dueDate: string) => {
    const row = loaded.current?.find((c) => c.dueDate === dueDate)
    const mine = settled.current?.kept?.dueDate === dueDate ? settled.current.kept : null
    return { step: mine ? mine.step : (row?.step ?? null), said: mine?.answer ? mine.answer.said : (row?.said ?? null) }
  }, [])

  const keep = useCallback<PlaceKeeper['keep']>(({ said, ...at }) => {
    const place: Place = { ...at, ...(said !== undefined && { answer: { said, saw: savedFor(at.dueDate).said } }) }
    waiting.current = join(waiting.current ?? failed.current?.place ?? null, place)
    failed.current = null
    setLeft((now) => join(now, place))
    setTurn((n) => n + 1)
  }, [savedFor])

  // Before the next is sent, so that what a load brought is known.
  useEffect(() => {
    loaded.current = checkins
    let isNews = false
    if (settled.current && settled.current.since !== checkins) {
      settled.current = null
      isNews = true
    }
    if (failed.current && JSON.stringify(savedFor(failed.current.place.dueDate)) !== failed.current.saved) {
      failed.current = null
      isNews = true
    }
    if (isNews) setLeft([failed.current?.place, inFlight.current, waiting.current].reduce<Place | null>((all, p) => (p ? join(all, p) : all), null))
  }, [checkins, savedFor])

  useEffect(() => {
    const place = waiting.current
    if (!canSave || isSending.current || !place) return
    waiting.current = null
    inFlight.current = place
    isSending.current = true
    const saved = JSON.stringify(savedFor(place.dueDate))
    const settle = (kept: Place | null) => (settled.current = { since: loaded.current, kept })
    const send = async () => {
      dismiss(placeNews().id)
      if (place.answer) dismiss(answerNews().id)
      let wasSaved = false
      try {
        await saveCheckinPlace(db, place)
        wasSaved = true
        settle(join(settled.current?.kept ?? null, place))
      } catch (error) {
        const code = error instanceof WriteError ? error.code : 'failed'
        // Finished meanwhile, here or on another device, so there is no place left to keep.
        if (code === 'already_finished') settle(null)
        else if (code === 'changed_since') {
          console.warn('answer not kept', code)
          settle(null)
          announce(answerNews())
        } else {
          console.warn('place not kept', code)
          announce(placeNews())
          if (waiting.current) waiting.current = join(place, waiting.current)
          else failed.current = { place, saved }
        }
      }
      inFlight.current = null
      const next = waiting.current
      // An answer given meanwhile came after this one.
      if (next?.answer && place.answer) {
        waiting.current = { ...next, answer: { said: next.answer.said, saw: wasSaved ? place.answer.said : place.answer.saw } }
      }
      if (!next) await refresh()
      isSending.current = false
      setTurn((n) => n + 1)
    }
    void send()
  }, [db, canSave, turn, refresh, announce, dismiss, savedFor])

  return useMemo(() => ({ keep, left }), [keep, left])
}
