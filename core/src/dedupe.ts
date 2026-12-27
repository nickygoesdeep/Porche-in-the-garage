import type { DraftTxn } from './csv.js'
import { daysBetween } from './dates.js'
import type { Cents, Txn } from './types.js'

export const TRANSFER_DAYS = 4

/** The text on one line with single spaces. */
export const tidyText = (text: string): string => text.trim().replace(/\s+/g, ' ')

/** Without CO, which ends company names too: a city left in is harmless, a payee taken out is not. */
const STATE =
  'A[KLRZ]|C[AT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY]'

/**
 * What to take out of a bank description, in order. Each leaves two spaces, the way banks pad
 * their columns, because a city and state can only be told from a name when a gap comes first.
 */
const NOISE = [
  /^\s*(?:SQ|TST|PAYPAL|PP)\s*\*/i,
  // Phone numbers.
  /(?<!\d)(?:1[-. ])?(?:\(\d{3}\) ?|\d{3}[-. ]?)\d{3}[-. ]?\d{4}(?!\d)/g,
  // Store and reference numbers: "STORE 12", "#12", "REF 12", "*2K4LM9", then anything with four digits.
  /(?<=\s)(?:(?:store|ref|no\.?)\s*#?|#)\s*[a-z]*\d[\w-]*/gi,
  /\*(?=[a-z]*\d)\w+/gi,
  /(?<=\s)(?=(?:[^\s\d]*\d){4})\S+/g,
  new RegExp(`\\s{2,}(?:[A-Za-z.']+(?:[ -][A-Za-z.']+){0,3},?\\s+)?(?:${STATE})(?:\\s+USA?)?\\s*$`),
]

/** In whole characters, longer than any bank's description. Some patterns above are slow on very long runs of spaces or signs. */
const MAX_LENGTH = 200

/** A name to show and group by, from what the bank wrote. Blank only when that is blank. */
export function tidyMerchant(description: string): string {
  const cleaned = NOISE.reduce((text, noise) => text.replace(noise, '  '), [...description.trim()].slice(0, MAX_LENGTH).join(''))
  const name = tidyText(cleaned.replaceAll('*', ' ')).replace(/[\s,:#-]+$/, '')
  if (!/\p{L}/u.test(name)) return tidyText(description)
  if (/\p{Ll}/u.test(name)) return name
  return name.toLowerCase().replace(/(?<![\p{L}\p{N}'’.])\p{L}/gu, (letter) => letter.toUpperCase())
}

/**
 * Names the rows of one file, in order, so the same row gets the same name every time it is
 * imported. The last part counts rows that are otherwise identical: two coffees in one day.
 * It uses the bank's own words, not the merchant name, so better merchant rules never make old
 * rows look new.
 */
export function fingerprinter(accountId: string): (date: string, amount: Cents, description: string) => string {
  const seen = new Map<string, number>()
  return (date, amount, description) => {
    const parts = [accountId, date, amount, tidyText(description).toLowerCase()]
    const key = JSON.stringify(parts)
    const count = (seen.get(key) ?? 0) + 1
    seen.set(key, count)
    return JSON.stringify([...parts, count])
  }
}

export const withoutExisting = (rows: DraftTxn[], existing: Set<string>): DraftTxn[] =>
  rows.filter((r) => !existing.has(r.fingerprint))

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

/**
 * Pairs that look like one move between two accounts; `a` is the money-out row. Closest dates first. A pair
 * that `isDismissed` is left out, and its rows may then match others. History counts too: it changes no balance, but
 * both halves of a payment would show as money in and out.
 */
export function findTransfers(
  txns: Txn[],
  isDismissed: (a: string, b: string) => boolean = () => false,
): { a: string; b: string }[] {
  const free = txns.filter((t) => t.transferId === null)
  const arrivals = new Map<Cents, Txn[]>()
  for (const t of free) if (t.amount > 0) arrivals.set(t.amount, arrivals.get(t.amount) ?? []).get(t.amount)!.push(t)
  const candidates = free
    .filter((t) => t.amount < 0)
    .flatMap((a) =>
      (arrivals.get(-a.amount) ?? [])
        .filter((b) => b.accountId !== a.accountId && !isDismissed(a.id, b.id))
        .map((b) => ({ a, b, gap: Math.abs(daysBetween(a.date, b.date)) })),
    )
    .filter(({ gap }) => gap <= TRANSFER_DAYS)
    .toSorted(
      (x, y) =>
        x.gap - y.gap ||
        compare(x.a.date, y.a.date) ||
        compare(x.b.date, y.b.date) ||
        compare(x.a.id, y.a.id) ||
        compare(x.b.id, y.b.id),
    )
  const used = new Set<string>()
  return candidates.flatMap(({ a, b }) => {
    if (used.has(a.id) || used.has(b.id)) return []
    used.add(a.id).add(b.id)
    return [{ a: a.id, b: b.id }]
  })
}
