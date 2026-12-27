import { useRef, useState } from 'react'
import { WriteError, type WriteErrorCode } from '../../../data/writes.js'
import { useApp } from './app.js'

/** Refusals that mean what is on screen is out of date. */
const OUT_OF_DATE: WriteErrorCode[] = ['not_found', 'not_enough_money', 'key_reused', 'changed_since', 'balance_not_zero', 'in_use']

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
 * can't save twice. Everything is loaded again before `run` returns, true when it saved.
 */
export function useSave(): Save {
  const { refresh } = useApp()
  const key = useRef(crypto.randomUUID())
  const running = useRef(false)
  const [status, setStatus] = useState<Pick<Save, 'busy' | 'error' | 'canRetry'>>({ busy: false, error: null, canRetry: false })

  async function run(write: (key: string) => Promise<unknown>): Promise<boolean> {
    if (running.current) return false
    running.current = true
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
      if (OUT_OF_DATE.includes(code)) await refresh()
    }
    running.current = false
    setStatus({ busy: false, error: failure?.error ?? null, canRetry: failure?.canRetry ?? false })
    return failure === null
  }

  return { ...status, run }
}
