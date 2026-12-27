import { reviewedIn } from '../../../../core/src/checkin.js'
import { formatCents } from '../../../../core/src/money.js'
import { changedSince } from '../../../../core/src/promises.js'
import { useApp } from '../../lib/app.js'
import { promiseTitle } from '../../lib/promiseWords.js'

/** Says when something entered late has changed the number the last promise was judged by. Its result stays. */
export function ChangedPromise() {
  const { ledger, promises, checkins } = useApp().data
  const last = promises.filter((p) => p.result !== 'open').toSorted((a, b) => (a.madeAt < b.madeAt ? 1 : -1))[0]
  const reviewed = last && reviewedIn(last, checkins)
  const now = last && reviewed?.finishedOn ? changedSince(last, ledger, reviewed.finishedOn) : null
  if (!last || now === null || now === undefined) return null
  return (
    <p className="card hint" role="note">
      Last week's promise, {promiseTitle(last, ledger)}, was settled at {formatCents(last.actual!)}. With what has been added since, it comes to{' '}
      {formatCents(now)}. The result stays as it was.
    </p>
  )
}
