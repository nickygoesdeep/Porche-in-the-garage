import { useState } from 'react'
import { WriteError } from '../../../data/writes.js'
import { useApp } from './app.js'
import type { Step } from './useWriter.js'

export interface Save {
  busy: boolean
  /** Why the last try failed, or that it isn't known yet. Until the next one. */
  error: string | null
  run(...steps: Step[]): Promise<boolean>
}

/**
 * One form's saves. `run` finishes once it is certain what happened and everything is loaded again, and
 * returns true when it was all saved. Nothing is ever sent again: after a failure, the next press is a new
 * save, worked out from the figures then on screen. If loading fails, the app is read-only until it works.
 */
export function useSave(): Save {
  const { refresh, writer } = useApp()
  const [status, setStatus] = useState<Pick<Save, 'busy' | 'error'>>({ busy: false, error: null })

  async function run(...steps: Step[]): Promise<boolean> {
    const finish = writer.start()
    if (!finish) return false
    setStatus({ busy: true, error: null })
    let error: string | null = null
    try {
      await writer.write(steps, () => setStatus({ busy: true, error: UNKNOWN }))
    } catch (failure) {
      const known = failure instanceof WriteError ? failure : new WriteError('failed')
      console.warn('not saved', known.code, known.dbCode)
      error = known.message
    }
    // Part of it may have been saved, or it was refused because the screen is out of date.
    await refresh()
    finish()
    setStatus({ busy: false, error })
    return error === null
  }

  return { ...status, run }
}

const UNKNOWN = "We couldn't confirm that was saved. Nothing else can be saved until we know."
