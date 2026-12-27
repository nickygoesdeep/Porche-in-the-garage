import { useCallback, useEffect, useState } from 'react'
import type { CsvMap } from '../../../core/src/csv.js'
import { loadForImport } from '../../../data/imports.js'
import { useApp } from './app.js'

export interface ImportData {
  /** The names of the account's rows that were imported before. */
  taken: Set<string>
  /** The columns used last time. */
  map: CsvMap | null
}

/**
 * What reading a file for this account needs. Nothing until an account is chosen, and `failed` when it couldn't
 * be loaded, because then every row would look new. It loads again whenever the app's figures do.
 */
export function useImportData(accountId: string): { ready: ImportData | null; failed: boolean; retry: () => void } {
  const { db, data } = useApp()
  const [found, setFound] = useState<{ accountId: string; data: ImportData | null; failed: boolean } | null>(null)
  const [tries, setTries] = useState(0)
  const { loadedAt } = data
  useEffect(() => {
    if (accountId === '') return
    let isWanted = true
    loadForImport(db, accountId).then(
      (loaded) => isWanted && setFound({ accountId, data: loaded, failed: false }),
      (error: unknown) => {
        console.warn('could not load what an import needs', error instanceof Error ? error.name : 'unknown')
        // What was loaded before stays, so that a half-finished import isn't lost.
        if (isWanted) setFound((was) => ({ accountId, data: was?.accountId === accountId ? was.data : null, failed: true }))
      },
    )
    return () => void (isWanted = false)
  }, [db, accountId, loadedAt, tries])
  const retry = useCallback(() => {
    setFound((was) => was && { ...was, failed: false })
    setTries((n) => n + 1)
  }, [])
  const here = found?.accountId === accountId ? found : null
  return { ready: here?.data ?? null, failed: here?.failed ?? false, retry }
}
