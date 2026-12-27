import { useMemo } from 'react'
import { toCheck } from '../../../core/src/review.js'
import { useApp } from './app.js'
import { checkGroups } from './checkGroups.js'

/** Everything waiting for the person to look at it, with the rows by merchant. */
export function useToCheck() {
  const { data, today } = useApp()
  const { ledger, rules, dismissed } = data
  return useMemo(() => {
    const found = toCheck(ledger, rules, dismissed, today)
    const groups = checkGroups(ledger, new Set(found.pairs.flatMap((p) => [p.out.id, p.in.id])))
    return { ...found, groups, rows: found.rows.length }
  }, [ledger, rules, dismissed, today])
}
