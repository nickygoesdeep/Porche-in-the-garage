import { formatCents } from '../../../core/src/money.js'
import type { Cents } from '../../../core/src/types.js'

const size = (cents: Cents): string => {
  const text = formatCents(Math.abs(cents))
  return text.includes('.') ? text : `${text}.00`
}

/** "$1,650.00", "−$16.90": for amounts in lists and large figures. Sentences use `formatCents`. */
export const exact = (cents: Cents): string => `${cents < 0 ? '\u2212' : ''}${size(cents)}`

/** "$84.12" spent, "+$2,150.00" in: for a purchase's own amount, where spending is negative. */
export const paid = (cents: Cents): string => `${cents > 0 ? '+' : ''}${size(cents)}`
