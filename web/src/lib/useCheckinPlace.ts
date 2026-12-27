import { useState } from 'react'
import type { Checkin, StepName } from '../../../core/src/checkin.js'
import { useApp } from './app.js'

type Said = Checkin['said']

/**
 * Where the person is in a check-in, and what they said about their promise. It starts from what was kept, moves at
 * once, and is kept as they go, so that any device can carry on from there.
 */
export function useCheckinPlace(dueDate: string, kept: Checkin | undefined) {
  const { keepPlace } = useApp()
  const [step, setStep] = useState<StepName | null>(kept?.step ?? null)
  // Until they answer here, an answer given on another device stands, and is never sent from this one.
  const [answer, setAnswer] = useState<Said | undefined>(undefined)

  return {
    step,
    setStep: (to: StepName) => {
      setStep(to)
      keepPlace({ dueDate, step: to, ...(answer !== undefined && { said: answer }) })
    },
    said: answer === undefined ? (kept?.said ?? null) : answer,
    setAnswer: (said: Said) => {
      setAnswer(said)
      keepPlace({ dueDate, step, said })
    },
  }
}
