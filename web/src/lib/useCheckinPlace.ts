import { useState } from 'react'
import type { Checkin, StepName } from '../../../core/src/checkin.js'
import { useApp } from './app.js'

type Said = Checkin['said']

/**
 * Where the person is in a check-in, and what they said about their promise. It starts from what was kept, moves at
 * once, and is kept as they go, so that any device can carry on from there. An answer is shown from here only until it
 * is loaded. From then on what was loaded is shown, so one given later on another device takes its place.
 */
export function useCheckinPlace(dueDate: string, kept: Checkin | undefined) {
  const { keep, left } = useApp().place
  const mine = left?.dueDate === dueDate ? left : null
  const [step, setStep] = useState<StepName | null>(mine?.step ?? kept?.step ?? null)

  return {
    step,
    setStep: (to: StepName) => {
      setStep(to)
      keep({ dueDate, step: to })
    },
    said: mine?.answer ? mine.answer.said : (kept?.said ?? null),
    setAnswer: (said: Said) => keep({ dueDate, step, said }),
  }
}
