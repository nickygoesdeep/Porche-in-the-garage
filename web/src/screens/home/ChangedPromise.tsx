import { reviewedIn } from '../../../../core/src/checkin.js'
import { daysBetween, formatDay } from '../../../../core/src/dates.js'
import { formatCents } from '../../../../core/src/money.js'
import { changedSince, promiseAfter } from '../../../../core/src/promises.js'
import { useApp } from '../../lib/app.js'
import { promiseTitle } from '../../lib/promiseWords.js'

/** After this many days since the check-in it is old news, and nothing is to be done about it. */
const NEWS_DAYS = 7

/** Says when something since has changed the number the last promise was judged by. Its result stays. */
export function ChangedPromise() {
  const { data, today } = useApp()
  const { ledger, promises, checkins } = data
  const last = promises.filter((p) => p.result !== 'open').toSorted((a, b) => Date.parse(b.madeAt) - Date.parse(a.madeAt))[0]
  const reviewed = last && reviewedIn(last, checkins)
  if (!last || !reviewed?.finishedOn || !reviewed.finishedAt || daysBetween(reviewed.finishedOn, today) > NEWS_DAYS) return null
  const now = changedSince(last, ledger, { on: reviewed.finishedOn, at: reviewed.finishedAt }, promiseAfter(last, promises))
  if (now === null) return null
  return (
    <p className="card hint" role="note">
      Your promise from {formatDay(last.madeOn, today)}, {promiseTitle(last, ledger)}, was settled at {formatCents(last.actual!)}. With what has been{' '}
      {last.kind === 'save' ? 'moved out' : 'added'} since, it comes to {formatCents(now)}. The result stays as it was.
    </p>
  )
}
