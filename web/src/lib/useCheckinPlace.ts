import { useState } from 'react'
import type { Checkin, StepName } from '../../../core/src/checkin.js'
import { useApp } from './app.js'

type Said = Checkin['said']

/**
 * Where the person is in a check-in, and what they said about their promise. It starts from what was kept, moves at
 * once, and is kept as they go, so that any device can carry on from there.
 */
export function useCheckinPlace(dueDate: string, kept: Checkin | undefined) {
  const { place } = useApp()
  // Coming straight back, what was loaded may not have caught up with where they left it.
  const [left] = useState(() => place.left(dueDate))
  const [step, setStep] = useState<StepName | null>(left?.step ?? kept?.step ?? null)
  // Until they answer here, an answer given on another device stands, and is never sent from this one.
  const [answer, setAnswer] = useState<Said | undefined>(left?.said)

  return {
    step,
    setStep: (to: StepName) => {
      setStep(to)
      place.keep({ dueDate, step: to, ...(answer !== undefined && { said: answer }) })
    },
    said: answer === undefined ? (kept?.said ?? null) : answer,
    setAnswer: (said: Said) => {
      setAnswer(said)
      place.keep({ dueDate, step, said })
    },
  }
}
