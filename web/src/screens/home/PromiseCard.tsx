import { currentDue } from '../../../../core/src/checkin.js'
import { formatCents } from '../../../../core/src/money.js'
import { promiseProgress } from '../../../../core/src/promises.js'
import { useApp } from '../../lib/app.js'
import { promiseTitle, promiseWords } from '../../lib/promiseWords.js'
import { Words } from '../../ui/Words.js'

const PARTS = 5

/** This week's promise and how it is going. Nothing when there isn't one. */
export function PromiseCard() {
  const { data, today } = useApp()
  const { ledger, promises, profile, checkins } = data
  const promise = promises.find((p) => p.result === 'open')
  if (!promise) return null
  const { dueDate } = currentDue(profile?.checkinDay ?? 0, checkins, today)
  const progress = promiseProgress(promise, ledger, dueDate > today ? dueDate : today)
  const { amount } = promise
  const said = promiseWords(promise, progress)
  // Whole parts only, so it never looks finished before it is.
  const filled = amount === null ? 0 : Math.min(PARTS, Math.max(0, Math.floor((progress.actual * PARTS) / amount)))
  return (
    <section className="card promise" aria-label="This week's promise">
      <div className="row">
        <h2>Promise: {promiseTitle(promise, ledger)}</h2>
        <Words said={said} />
      </div>
      {amount !== null && (
        <div className="parts" aria-hidden="true" title={`${formatCents(progress.actual)} of ${formatCents(amount)}`}>
          {Array.from({ length: PARTS }, (_, i) => (
            <span key={i} className={i < filled ? 'done' : undefined} />
          ))}
        </div>
      )}
    </section>
  )
}
