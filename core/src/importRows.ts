import type { DraftTxn } from './csv.js'
import { daysBetween } from './dates.js'
import type { AccountKind, Cents, Ledger, Txn } from './types.js'

/** How many days a bank can take to show something the person already typed in. */
const TYPED_DAYS = 4

export interface SortedRows {
  fresh: DraftTxn[]
  /** Imported before: the same row, by the bank's own words. */
  already: DraftTxn[]
  /** New to the bank file, but just like one the person added by hand. Adding it too would count it twice. */
  typed: { row: DraftTxn; txn: Txn }[]
}

/** Sorts the rows of a file by whether they are there already. `existing` holds the names of the account's imported rows. */
export function sortRows(rows: DraftTxn[], existing: Set<string>, l: Ledger, accountId: string): SortedRows {
  const already = rows.filter((r) => existing.has(r.fingerprint))
  const others = rows.filter((r) => !existing.has(r.fingerprint))
  const byHand = l.txns.filter((t) => t.accountId === accountId && t.importBatchId === null && !t.adjustment)
  const close = byHand
    .flatMap((txn) => others.filter((r) => r.amount === txn.amount).map((row) => ({ row, txn, gap: Math.abs(daysBetween(txn.date, row.date)) })))
    .filter(({ gap }) => gap <= TYPED_DAYS)
    .toSorted((a, b) => a.gap - b.gap)
  const pairs = new Map<DraftTxn, Txn>()
  const used = new Set<Txn>()
  for (const { row, txn } of close) {
    if (pairs.has(row) || used.has(txn)) continue
    pairs.set(row, txn)
    used.add(txn)
  }
  return {
    fresh: others.filter((r) => !pairs.has(r)),
    already,
    typed: others.flatMap((row) => (pairs.has(row) ? [{ row, txn: pairs.get(row)! }] : [])),
  }
}

/**
 * The same row under the next free name, for something that really did happen again. The last part of a name
 * counts rows that are otherwise the same, so this is the name it has in a file that lists them all.
 */
export function asRepeat(row: DraftTxn, taken: Set<string>): DraftTxn {
  const parts = JSON.parse(row.fingerprint) as [...unknown[], number]
  let count = parts.at(-1) as number
  let fingerprint = row.fingerprint
  while (taken.has(fingerprint)) fingerprint = JSON.stringify([...parts.slice(0, -1), ++count])
  return { ...row, fingerprint }
}

export interface Totals {
  count: number
  moneyIn: Cents
  /** Positive. */
  moneyOut: Cents
  first: string
  last: string
}

export function totalsOf(rows: DraftTxn[]): Totals | null {
  const dates = rows.map((r) => r.date).toSorted()
  if (dates.length === 0) return null
  const sum = (amounts: Cents[]) => amounts.reduce((total, amount) => total + amount, 0)
  return {
    count: rows.length,
    moneyIn: sum(rows.filter((r) => r.amount > 0).map((r) => r.amount)),
    moneyOut: 0 - sum(rows.filter((r) => r.amount < 0).map((r) => r.amount)),
    first: dates[0]!,
    last: dates.at(-1)!,
  }
}

/** Most of what happens on a card is purchases. If most of a file is money in, its signs are probably the other way round. */
export const looksSwapped = (rows: DraftTxn[], kind: AccountKind): boolean =>
  kind === 'card' && rows.filter((r) => r.amount > 0).length * 2 > rows.length
