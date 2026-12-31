import { formatCents } from '../../../core/src/money.js'
import type { AccountKind, Cents } from '../../../core/src/types.js'
import { isOwed } from '../lib/accountFields.js'
import { exact } from '../lib/amounts.js'

/** A balance in a list. Money owed is a minus to the eye, and "You owe" to a screen reader. */
export function Balance({ kind, balance }: { kind: AccountKind; balance: Cents }) {
  if (balance < 0) {
    return (
      <>
        <span className="unseen">You owe {formatCents(-balance)}</span>
        <span aria-hidden="true">{exact(balance)}</span>
      </>
    )
  }
  return <>{isOwed(kind) && balance > 0 ? `${exact(balance)} in credit` : exact(balance)}</>
}
