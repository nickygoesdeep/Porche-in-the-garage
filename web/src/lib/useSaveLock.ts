import { useCallback, useRef, useState } from 'react'

/** Starts a save and returns how to end it, or null while another save is still running. */
export type StartSave = () => (() => void) | null

/** One save at a time across every screen, since each is worked out from figures the last one may change. */
export function useSaveLock(): { saving: boolean; startSave: StartSave } {
  // The ref answers at once: two presses can land before the screen is drawn again.
  const locked = useRef(false)
  const [saving, setSaving] = useState(false)
  const startSave = useCallback(() => {
    if (locked.current) return null
    locked.current = true
    setSaving(true)
    return () => {
      locked.current = false
      setSaving(false)
    }
  }, [])
  return { saving, startSave }
}
