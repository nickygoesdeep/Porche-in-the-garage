import { useMemo } from 'react'
import { billsToSuggest, transfersToSuggest } from '../../../core/src/review.js'
import { useApp } from './app.js'
import { checkGroups } from './checkGroups.js'

/** Everything waiting for the person to look at it. Rows that may be half of a transfer are asked about as that first. */
export function useToCheck() {
  const { data, today } = useApp()
  const { ledger, rules, dismissed } = data
  return useMemo(() => {
    const pairs = transfersToSuggest(ledger, dismissed)
    const groups = checkGroups(ledger, new Set(pairs.flatMap((p) => [p.out.id, p.in.id])))
    const bills = billsToSuggest(ledger, rules, dismissed, today)
    const rows = groups.reduce((sum, g) => sum + g.rows.length, 0)
    return { pairs, groups, bills, rows, total: rows + pairs.length + bills.length }
  }, [ledger, rules, dismissed, today])
}
