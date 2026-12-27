import { needsCheck } from './activity.js'
import { findTransfers } from './dedupe.js'
import { isTracked } from './ledger.js'
import { findRepeats } from './recurring.js'
import type { Cents, Ledger, Repeat, Txn } from './types.js'

/** From now on, this merchant's imported rows start with this job. */
export interface Rule {
  id: string
  merchant: string
  jobId: string
}

/** A suggestion the person turned down. `about` says which one, and `amount` is only for repeating payments. */
export interface Dismissal {
  kind: 'transfer' | 'repeat'
  about: string
  amount: Cents | null
}

export interface RepeatingPayment {
  merchant: string
  amount: Cents
  repeat: Repeat
  nextDate: string
}

const plain = (name: string): string => name.trim().toLowerCase()
/** Within 10% of each other: the same payment, with its price drifting. */
const isSimilar = (a: Cents, b: Cents): boolean => a * 10 <= b * 11 && b * 10 <= a * 11

/** What to call a merchant in a rule: the name the bank uses, because that is what the next file will say. */
export const bankNameOf = (t: Txn): string => t.importedAs ?? t.merchant

/** The one name the bank has for all of these, in the first one's spelling, or null when it has several. */
export function oneBankName(rows: Txn[]): string | null {
  const [first, ...rest] = rows.map(bankNameOf)
  return first !== undefined && rest.every((name) => name.toLowerCase() === first.toLowerCase()) ? first : null
}

export const ruleFor = (rules: Rule[], merchant: string): Rule | undefined =>
  rules.find((r) => r.merchant.toLowerCase() === merchant.toLowerCase())

export const transferDismissal = (outId: string, inId: string): Dismissal => ({ kind: 'transfer', about: `${outId} ${inId}`, amount: null })
export const repeatDismissal = (r: Pick<RepeatingPayment, 'merchant' | 'amount' | 'repeat'>): Dismissal => ({
  kind: 'repeat', about: `${r.repeat} ${plain(r.merchant)}`, amount: r.amount,
})

/** Pairs that look like one move between two accounts, less those turned down. Nothing is joined until the person says so. */
export function transfersToSuggest(l: Ledger, dismissed: Dismissal[]): { out: Txn; in: Txn }[] {
  const no = new Set(dismissed.filter((d) => d.kind === 'transfer').map((d) => d.about))
  const byId = new Map(l.txns.map((t) => [t.id, t]))
  return findTransfers(
    l.txns.filter((t) => !t.adjustment),
    (outId, inId) => no.has(transferDismissal(outId, inId).about),
  ).map(({ a, b }) => ({ out: byId.get(a)!, in: byId.get(b)! }))
}

/** Repeating payments that look like a bill, less those turned down and those that are a bill already. */
export function billsToSuggest(l: Ledger, rules: Rule[], dismissed: Dismissal[], today: string): RepeatingPayment[] {
  const everyday = new Set(l.accounts.filter((a) => !isTracked(a.kind)).map((a) => a.id))
  const txns = l.txns.filter((t) => everyday.has(t.accountId) && !t.adjustment)
  const bills = l.jobs.filter((j) => j.kind === 'bill')
  const isBill = (jobId: string | null | undefined) => bills.some((b) => b.id === jobId)
  return findRepeats(txns, today).filter((r) => {
    const { about } = repeatDismissal(r)
    if (dismissed.some((d) => d.kind === 'repeat' && d.about === about && isSimilar(d.amount ?? 0, r.amount))) return false
    if (isBill(ruleFor(rules, r.merchant)?.jobId) || bills.some((b) => plain(b.name) === plain(r.merchant))) return false
    return !txns.some((t) => plain(t.merchant) === plain(r.merchant) && isSimilar(-t.amount, r.amount) && t.splits.some((s) => isBill(s.jobId)))
  })
}

/** Everything waiting for the person to look at it. Rows that may be half of a transfer are asked about as that first. */
export function toCheck(l: Ledger, rules: Rule[], dismissed: Dismissal[], today: string) {
  const pairs = transfersToSuggest(l, dismissed)
  const inPairs = new Set(pairs.flatMap((p) => [p.out.id, p.in.id]))
  const rows = l.txns.filter((t) => !inPairs.has(t.id) && needsCheck(l, t))
  const bills = billsToSuggest(l, rules, dismissed, today)
  return { pairs, rows, bills, total: rows.length + pairs.length + bills.length }
}
