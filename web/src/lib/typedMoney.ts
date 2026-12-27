import { parseAmount } from '../../../core/src/amounts.js'
import { formatCents } from '../../../core/src/money.js'
import type { Cents } from '../../../core/src/types.js'

/** The most the database holds in one amount: a billion dollars. */
const MOST: Cents = 100_000_000_000

/**
 * An amount someone typed, always without a sign: which way the money goes is a separate question on
 * the form. Bank shorthand such as "20 CR" is for files, so it is refused here.
 */
export function readMoney(typed: string): { cents: Cents } | { problem: string } {
  const text = typed.trim()
  if (text === '') return { problem: 'Type an amount.' }
  if (/^\$?[-\u2212]/.test(text)) return { problem: 'Type the amount without a minus sign.' }
  const cents = /^[\d.,$]+$/.test(text) ? parseAmount(text) : null
  if (cents === null) return { problem: "That can't be read as an amount. Type it like 1250 or 1,250.50." }
  if (cents > MOST) return { problem: 'That is more than this app can hold.' }
  return { cents }
}

/** An amount as it goes back into a text box: "1,204.50". */
export const moneyText = (cents: Cents): string => formatCents(Math.abs(cents)).slice(1)
