import { useEffect, useRef, useState } from 'react'
import { WriteError } from '../../../data/writes.js'
import { useApp } from './app.js'
import { failedNews, savedNews } from './saveNews.js'
import type { Step, Writer } from './useWriter.js'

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
 * A failure is always shown: by the form, or across the app if the form has gone.
 */
export function useSave(): Save {
  return useSaveWith(useApp())
}

interface SaveWith {
  refresh: () => Promise<void>
  writer: Writer
  /** Only for a change that has nothing to do with the ledger: it doesn't wait for an earlier save that is in doubt. */
  isApart?: boolean
}

/** The same, for a screen that has to work when the money couldn't be loaded. */
export function useSaveWith({ refresh, writer, isApart = false }: SaveWith): Save {
  const [status, setStatus] = useState<Pick<Save, 'busy' | 'error'>>({ busy: false, error: null })

  const isHere = useRef(true)
  /** A failure not on screen yet. The reload it ends with can take the form away before it is drawn. */
  const unseen = useRef<WriteError | null>(null)
  useEffect(() => {
    if (status.error) unseen.current = null
  }, [status])
  const { announce } = writer
  useEffect(() => {
    isHere.current = true
    return () => {
      isHere.current = false
      if (unseen.current) announce(failedNews(unseen.current))
      unseen.current = null
    }
  }, [announce])

  async function run(...steps: Step[]): Promise<boolean> {
    const finish = writer.start()
    if (!finish && !(isApart && writer.unconfirmed)) return false
    setStatus({ busy: true, error: null })
    let error: WriteError | null = null
    let hasWaited = false
    try {
      hasWaited = await writer.write(steps, () => setStatus({ busy: true, error: UNKNOWN }))
    } catch (failure) {
      error = failure instanceof WriteError ? failure : new WriteError('failed')
      console.warn('not saved', error.code, error.dbCode)
    }
    // Part of it may have been saved, or it was refused because the screen is out of date.
    await refresh()
    finish?.()
    if (!error && hasWaited) announce(savedNews())
    if (error && !isHere.current) announce(failedNews(error))
    else unseen.current = error
    setStatus({ busy: false, error: error?.message ?? null })
    return error === null
  }

  return { ...status, run }
}

const UNKNOWN = "We couldn't confirm that was saved. No other change to your money can be saved until we know."
