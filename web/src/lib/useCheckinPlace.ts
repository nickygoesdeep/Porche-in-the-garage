import { useEffect, useRef, useState } from 'react'
import type { Checkin, StepName } from '../../../core/src/checkin.js'
import { saveCheckinPlace } from '../../../data/checkins.js'
import { WriteError } from '../../../data/writes.js'
import { useApp } from './app.js'
import { useSave } from './useSave.js'

type Said = Checkin['said']

/**
 * Where the person is in a check-in, and what they said about their promise. It starts from what was kept, moves at
 * once, and is kept as soon as something can be saved, so that any device can carry on from there.
 */
export function useCheckinPlace(dueDate: string, kept: Checkin | undefined) {
  const { db, readOnly } = useApp()
  const save = useSave()
  const [step, setStep] = useState<StepName | null>(kept?.step ?? null)
  // Until they answer here, an answer given on another device stands.
  const [answer, setAnswer] = useState<Said | undefined>(undefined)
  const said = answer === undefined ? (kept?.said ?? null) : answer

  const place = `${step} ${said}`
  const tried = useRef(place)
  useEffect(() => {
    // Each place is tried once. If that fails it is said, and moving on tries the next.
    if (readOnly || step === null || tried.current === place) return
    tried.current = place
    const keep = async () => {
      try {
        await saveCheckinPlace(db, { dueDate, step, said })
      } catch (error) {
        // Finished on another device. The load after this shows that, and there is no place left to keep.
        if (!(error instanceof WriteError && error.code === 'already_finished')) throw error
      }
    }
    void save.run({ set: keep })
  })

  return { step, setStep, said, setAnswer, failed: save.error !== null }
}
