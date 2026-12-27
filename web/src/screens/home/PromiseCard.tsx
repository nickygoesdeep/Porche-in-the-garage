import { formatDay } from '../../../../core/src/dates.js'
import { formatCents } from '../../../../core/src/money.js'
import type { Overview } from '../../../../core/src/overview.js'
import { promiseTitle } from '../../../../core/src/promises.js'
import { useApp } from '../../lib/app.js'
import { promiseWords } from '../../lib/promiseWords.js'
import { Words } from '../../ui/Words.js'

const PARTS = 5

/** This week's promise and how it is going. Nothing when there isn't one. */
export function PromiseCard({ now }: { now: Overview['promise'] }) {
  const { data, today } = useApp()
  if (!now) return null
  const { promise, progress, period } = now
  const { amount, payTold } = promise
  const said = promiseWords(promise, progress)
  // Whole parts only, so it never looks finished before it is.
  const filled = amount === null ? 0 : Math.min(PARTS, Math.max(0, Math.floor((progress.actual * PARTS) / amount)))
  return (
    <section className="card promise" aria-label="This week's promise">
      <div className="row">
        <h2>Promise: {promiseTitle(promise, data.ledger)}</h2>
        <Words said={said} />
      </div>
      {amount !== null && (
        <div className="parts" aria-hidden="true" title={`${formatCents(progress.actual)} of ${formatCents(amount)}`}>
          {Array.from({ length: PARTS }, (_, i) => (
            <span key={i} className={i < filled ? 'done' : undefined} />
          ))}
        </div>
      )}
      {payTold !== null && progress.result === 'open' && (
        <p className="hint">
          Pay {formatCents(payTold)} in all by {formatDay(period.to, today)}.
        </p>
      )}
    </section>
  )
}
