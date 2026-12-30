import { useMemo } from 'react'
import { readKept, writeKept } from './useKeptHere.js'

/** The suggestions with a press that got no answer. It could still arrive, so nothing may say that it didn't. */
export interface Unanswered {
  has(id: string): boolean
  add(id: string): void
}

/** Kept above the screens and in this tab, until they sign out. Approvals and undos have the same ids, so each has its own `name`. */
export function useUnanswered(userId: string, name: 'unanswered' | 'unanswered-undos'): Unanswered {
  return useMemo(() => {
    const all = new Set(readKept<string[]>(userId, name))
    return {
      has: (id) => all.has(id),
      add: (id) => {
        all.add(id)
        writeKept(userId, name, [...all])
      },
    }
  }, [userId, name])
}
