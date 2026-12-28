import { addDays, daysBetween } from './dates.js'
import { dueDateAfter } from './shortfall.js'
import type { Cents, Repeat, Txn } from './types.js'

const MIN_CHARGES = 3
/** How late the next charge can be before we take it that they stopped. */
const LATE_DAYS = 10

/** The days that may pass between two charges. */
const GAPS: [repeat: Repeat, min: number, max: number][] = [
  ['weekly', 6, 8],
  ['biweekly', 12, 16],
  ['monthly', 26, 35],
  ['quarterly', 84, 98],
  ['yearly', 355, 375],
]

/** Splits charges, smallest first, into groups whose amounts are all within 10% of each other. */
function bySimilarAmount(charges: Txn[]): Txn[][] {
  const groups: Txn[][] = []
  for (const charge of charges.toSorted((a, b) => b.amount - a.amount)) {
    const group = groups.at(-1)
    if (group && charge.amount * 10 >= group[0]!.amount * 11) group.push(charge)
    else groups.push([charge])
  }
  return groups
}

/** The one interval that every gap fits, if there is one. */
function steadyRepeat(dates: string[]): Repeat | null {
  const gaps = dates.slice(1).map((date, i) => daysBetween(dates[i]!, date))
  return GAPS.find(([, min, max]) => gaps.every((gap) => gap >= min && gap <= max))?.[0] ?? null
}

/** Charges that look like a bill still being paid, by merchant then amount. `nextDate` can be a few days ago. */
export function findRepeats(
  txns: Txn[],
  today: string,
): { merchant: string; amount: Cents; repeat: Repeat; nextDate: string }[] {
  const charges = txns.filter((t) => t.amount < 0 && t.transferId === null && t.merchant.trim() !== '')
  const merchants = new Map<string, Txn[]>()
  for (const charge of charges) {
    const name = charge.merchant.trim().toLowerCase()
    merchants.set(name, merchants.get(name) ?? []).get(name)!.push(charge)
  }
  return [...merchants]
    .toSorted(([a], [b]) => (a < b ? -1 : 1))
    .flatMap(([, group]) => bySimilarAmount(group))
    .filter((group) => group.length >= MIN_CHARGES)
    .flatMap((group) => {
      const inOrder = group.toSorted((a, b) => (a.date < b.date ? -1 : 1))
      const repeat = steadyRepeat(inOrder.map((t) => t.date))
      const latest = inOrder.at(-1)!
      if (!repeat) return []
      return [{ merchant: latest.merchant, amount: -latest.amount, repeat, nextDate: dueDateAfter(latest.date, repeat, 1) }]
    })
    .filter(({ nextDate }) => nextDate >= addDays(today, -LATE_DAYS))
}
