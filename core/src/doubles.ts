import { addDays } from './dates.js'
import { tidyMerchant } from './dedupe.js'
import type { Change } from './readChanges.js'
import type { Cents, Ledger } from './types.js'

/** How many days a bank can take to show something that is already here. */
const DAYS = 4

interface Entry {
  accountId: string
  date: string
  amount: Cents
}

/** What is there to be the same as. */
function shelf<B extends Entry>(there: B[] = []) {
  const byAmount = new Map<string, Map<string, B[]>>()
  const nameOf = (e: Entry) => `${e.accountId} ${e.amount}`
  const add = (b: B) => {
    const dates = byAmount.get(nameOf(b)) ?? new Map<string, B[]>()
    byAmount.set(nameOf(b), dates)
    const known = dates.get(b.date)
    if (known) known.push(b)
    else dates.set(b.date, [b])
  }
  there.forEach(add)
  /** Takes the nearest there is for each of these, the closest pairs first. */
  function take<A extends Entry>(some: A[]): Map<A, B> {
    const pairs = new Map<A, B>()
    for (let gap = 0; gap <= DAYS; gap++) {
      for (const a of some) {
        const dates = byAmount.get(nameOf(a))
        if (!dates || pairs.has(a)) continue
        const b = dates.get(addDays(a.date, -gap))?.shift() ?? dates.get(addDays(a.date, gap))?.shift()
        if (b) pairs.set(a, b)
      }
    }
    return pairs
  }
  return { add, take }
}

/**
 * Which of these is likely one of those: on the same account, of the same amount and within a few days. The nearest first,
 * and each is used once.
 */
export const pairUp = <A extends Entry, B extends Entry>(some: A[], there: B[]): Map<A, B> => shelf(there).take(some)

/** What a suggested purchase, or money in, is likely the same as. */
export interface Double extends Pick<Entry, 'date' | 'amount'> {
  /** The transaction's, or the suggestion's it is in. */
  id: string
  /** Only suggested so far. */
  isWaiting: boolean
  name: string
}

/**
 * For each suggestion, by its id, those of its changes that are likely there already, by their place in it. Of two
 * suggestions with the same purchase only the later in the list says so.
 */
export function likelyDoubles(all: { id: string; changes: Change[] }[], l: Ledger): Map<string, Map<number, Double>> {
  const lists = all.map(({ id, changes }) => changes.flatMap((c, at) => (c.type === 'add_transaction' ? [{ ...c, id, at }] : [])))
  const found = new Map<string, Map<number, Double>>()
  const note = ({ id, at }: { id: string; at: number }, double: Double) => found.set(id, (found.get(id) ?? new Map()).set(at, double))

  const inLedger = pairUp(lists.flat(), l.txns.filter((t) => !t.adjustment))
  for (const [row, t] of inLedger) note(row, { id: t.id, isWaiting: false, name: t.merchant || t.description, date: t.date, amount: t.amount })
  const waiting = shelf<(typeof lists)[number][number]>()
  for (const own of lists) {
    for (const [row, other] of waiting.take(own.filter((r) => !inLedger.has(r)))) {
      note(row, { id: other.id, isWaiting: true, name: tidyMerchant(other.description), date: other.date, amount: other.amount })
    }
    own.forEach(waiting.add)
  }
  return found
}
