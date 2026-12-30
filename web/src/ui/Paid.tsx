import type { Cents } from '../../../core/src/types.js'
import { paid } from '../lib/amounts.js'

/** What a purchase came to, or money in. No sign means paid, which a screen reader is told in words. */
export function Paid({ cents, strong }: { cents: Cents; strong?: boolean | undefined }) {
  const Amount = strong ? 'strong' : 'span'
  return (
    <>
      <span className="unseen">{cents < 0 ? 'paid' : 'money in'} </span>
      <Amount className="amount">{paid(cents)}</Amount>
    </>
  )
}
