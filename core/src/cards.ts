import { carriedDebt, compareEntries, countedOn, recordedCarriedDebt } from './ledger.js'
import type { Cents, Ledger } from './types.js'

/**
 * How a payment or refund on a card is used: new charges first, then carried debt,
 * and anything left is a credit on the card. All amounts are positive, except that
 * `owed` is negative when the card is already in credit.
 */
export function splitCardCredit(
  credit: Cents,
  owed: Cents,
  carried: Cents,
): { newPart: Cents; debtPart: Cents; overpaid: Cents } {
  const debt = Math.min(carried, Math.max(0, owed))
  const newPart = Math.min(credit, Math.max(0, owed - debt))
  const debtPart = Math.min(credit - newPart, debt)
  return { newPart, debtPart, overpaid: credit - newPart - debtPart }
}

/** The carried debt that moves along with a balance transfer: carried debt goes first. */
export function balanceTransferPortion(amount: Cents, carriedFrom: Cents): Cents {
  return Math.min(amount, carriedFrom)
}

/**
 * New `debtPortion` values to store after a change on a card. When a charge that was already
 * paid for is deleted or lowered, its payment has really paid off carried debt. Until that is
 * recorded, carried debt would grow back with the next purchase and overstate free money.
 * The latest payments and refunds take it first. Empty when there is nothing to fix.
 */
export function carriedDebtRepair(l: Ledger, cardId: string): { txnId: string; debtPortion: Cents }[] {
  let excess = recordedCarriedDebt(l, cardId) - carriedDebt(l, cardId)
  const repairs: { txnId: string; debtPortion: Cents }[] = []
  const latestFirst = countedOn(l, cardId).toSorted((a, b) => compareEntries(b, a))
  for (const t of latestFirst) {
    const extra = Math.min(excess, t.amount - t.debtPortion)
    if (t.amount <= 0 || extra <= 0) continue
    repairs.push({ txnId: t.id, debtPortion: t.debtPortion + extra })
    excess -= extra
  }
  return repairs
}
