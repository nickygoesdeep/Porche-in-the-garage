import type { Cents } from './types.js'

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
