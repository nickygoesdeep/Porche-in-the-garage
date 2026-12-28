import { formatCents } from '../../../core/src/money.js'
import type { Cents } from '../../../core/src/types.js'

/** "+$2,150" for money in, "-$38" for money out. */
export const signed = (cents: Cents): string => `${cents > 0 ? '+' : ''}${formatCents(cents)}`

/** "1 row", "12 rows", "5,000 rows". */
export const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
