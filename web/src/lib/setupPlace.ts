import { useEffect, useState } from 'react'
import type { JobFields } from './jobFields.js'
import type { Kept } from './useKeptHere.js'

/** How far someone has come in setup, and what they picked or typed there that isn't saved yet. */
export interface SetupDraft {
  step: number
  /** What was typed for each starter job picked, by its slug. */
  picked: Record<string, JobFields>
  /** Their own job, while its form is open. */
  own: JobFields | null
}

export const noSetupDraft = (step: number): SetupDraft => ({ step, picked: {}, own: null })

export type SetupKept = Kept<SetupDraft>

interface Entry {
  setupStep: number
  /** The entry before this one is the step before it, so going back is the browser's own Back. */
  hasBefore: boolean
}

const entryNow = (): Entry | null => (typeof window.history.state?.setupStep === 'number' ? window.history.state : null)

/**
 * Which step of setup is on screen. Each is an entry in the browser's history, so its Back goes to the step before, and
 * the screen's own Back does the same. `last` is the furthest step there is anything to do in. Someone past it is brought
 * back to it for good, so that they don't move on by themselves once there is more to do.
 */
export function useSetupStep(first: number, last: number, onStep: (step: number) => void) {
  const [at, setStep] = useState(first)
  const step = Math.min(at, last)
  useEffect(() => {
    window.history.replaceState({ setupStep: first, hasBefore: entryNow()?.hasBefore ?? false } satisfies Entry, '')
    const update = () => {
      const entry = entryNow()
      if (entry) setStep(entry.setupStep)
    }
    window.addEventListener('popstate', update)
    return () => window.removeEventListener('popstate', update)
    // Only where it began: from then on the history says.
  }, [])
  useEffect(() => {
    if (at <= last) return
    window.history.replaceState({ setupStep: last, hasBefore: false } satisfies Entry, '')
    setStep(last)
  }, [at, last])
  useEffect(() => onStep(step), [step, onStep])

  return {
    step,
    next: () => {
      window.history.pushState({ setupStep: step + 1, hasBefore: true } satisfies Entry, '')
      setStep(step + 1)
    },
    back: () => {
      if (entryNow()?.hasBefore) return window.history.back()
      window.history.replaceState({ setupStep: step - 1, hasBefore: false } satisfies Entry, '')
      setStep(step - 1)
    },
  }
}
