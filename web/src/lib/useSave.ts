import { useRef, useState } from 'react'
import { WriteError } from '../../../data/writes.js'
import { useApp } from './app.js'

export interface Save {
  busy: boolean
  /** Why the last try failed, until the next one. */
  error: string | null
  /** The save never got an answer, so trying the same thing again makes sense. */
  canRetry: boolean
  run(write: (key: string) => Promise<unknown>): Promise<boolean>
}

/**
 * Runs one form's saves. The key stays the same until a save succeeds, so a retry after a lost reply
 * can't save twice. No other form can save until this one has finished and everything is loaded again; if
 * that loading fails, the app is read-only until it works. `run` returns true when it saved.
 */
export function useSave(): Save {
  const { refresh, startSave } = useApp()
  const key = useRef(crypto.randomUUID())
  const [status, setStatus] = useState<Pick<Save, 'busy' | 'error' | 'canRetry'>>({ busy: false, error: null, canRetry: false })

  async function run(write: (key: string) => Promise<unknown>): Promise<boolean> {
    const finish = startSave()
    if (!finish) return false
    setStatus({ busy: true, error: null, canRetry: false })
    let failure: { error: string; canRetry: boolean } | null = null
    try {
      await write(key.current)
      key.current = crypto.randomUUID()
      await refresh()
    } catch (error) {
      const code = error instanceof WriteError ? error.code : 'failed'
      console.warn('save failed', code, error instanceof WriteError ? error.dbCode : 'unexpected')
      failure = { error: error instanceof WriteError ? error.message : new WriteError('failed').message, canRetry: code === 'failed' }
      if (code === 'key_reused') key.current = crypto.randomUUID()
      // It may have been saved without an answer, saved in part, or refused because the screen is out of date.
      await refresh()
    }
    finish()
    setStatus({ busy: false, error: failure?.error ?? null, canRetry: failure?.canRetry ?? false })
    return failure === null
  }

  return { ...status, run }
}
