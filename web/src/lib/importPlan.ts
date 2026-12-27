import { withNew } from '../../../core/src/changes.js'
import type { DraftTxn } from '../../../core/src/csv.js'
import { asRepeat, sortRows, type SortedRows } from '../../../core/src/importRows.js'
import { accountBalance } from '../../../core/src/ledger.js'
import type { Account, Cents, Ledger } from '../../../core/src/types.js'

export interface ImportPlan extends SortedRows {
  /** What will be imported: the new rows, and the others the person ticked. */
  rows: DraftTxn[]
  /** Of those, how many are from the account's first day or before, and so change no balance. */
  history: number
  /** Of those, how many have a date still to come. */
  future: number
  before: Cents
  after: Cents
}

/** `extra` holds the names of rows that look like repeats but are to be added all the same. */
export function planImport(l: Ledger, account: Account, read: DraftTxn[], taken: Set<string>, extra: Set<string>, today: string): ImportPlan {
  const sorted = sortRows(read, taken, l, account.id)
  const names = new Set([...taken, ...read.map((r) => r.fingerprint)])
  const again = sorted.already
    .filter((r) => extra.has(r.fingerprint))
    .map((r) => {
      const row = asRepeat(r, names)
      names.add(row.fingerprint)
      return row
    })
  const typed = sorted.typed.flatMap(({ row }) => (extra.has(row.fingerprint) ? [row] : []))
  const rows = [...sorted.fresh, ...typed, ...again]
  return {
    ...sorted,
    rows,
    history: rows.filter((r) => r.date <= account.startDate).length,
    future: rows.filter((r) => r.date > today).length,
    before: accountBalance(l, account.id),
    after: accountBalance(withNew(l, ...rows.map((r) => ({ accountId: account.id, date: r.date, amount: r.amount }))), account.id),
  }
}
