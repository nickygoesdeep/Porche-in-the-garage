import { useMemo } from 'react'
import { readKept, writeKept } from './useKeptHere.js'

/** The suggestions with a press that got no answer. It could still arrive, so nothing may say that it didn't. */
export interface Unanswered {
  has(id: string): boolean
  add(id: string): void
}

/** Kept above the screens and in this tab, until they sign out. */
export function useUnanswered(userId: string): Unanswered {
  return useMemo(() => {
    const all = new Set(readKept<string[]>(userId, 'unanswered'))
    return {
      has: (id) => all.has(id),
      add: (id) => {
        all.add(id)
        writeKept(userId, 'unanswered', [...all])
      },
    }
  }, [userId])
}
