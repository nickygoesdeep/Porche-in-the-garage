import { useMemo } from 'react'
import { summary } from '../../../core/src/ledger.js'
import { formatCents } from '../../../core/src/money.js'
import { suggest, type Suggestion } from '../../../core/src/suggest.js'
import { useApp } from '../lib/app.js'
import { moveSteps } from '../lib/moveSteps.js'
import { withKeys } from '../lib/suggestionKeys.js'
import { useSave } from '../lib/useSave.js'
import { SaveError } from './Form.js'

/** What core suggests doing with the free money, or taking back, one at a time or all at once. */
export function Suggestions() {
  const { db, data, today, readOnly } = useApp()
  const { ledger } = data
  const placeAll = useSave()
  // Kept between renders, since it goes through every row there is.
  const [isTakingBack, suggestions] = useMemo(() => [summary(ledger).noJobYet < 0, suggest(ledger, today)], [ledger, today])
  return (
    <>
      {suggestions.length > 0 && (
        <section>
          <h2>Suggestions</h2>
          <p className="hint">
            {isTakingBack ? 'Tap one to take the money back.' : 'Tap a block to place it.'} Nothing moves until you do.
          </p>
          <ul className="cards two-wide">
            {withKeys(suggestions).map(({ suggestion, key }) => (
              <SuggestionRow key={key} suggestion={suggestion} locked={placeAll.busy} />
            ))}
          </ul>
          {suggestions.length > 1 && (
            <button
              className="button outline"
              disabled={readOnly || placeAll.busy}
              onClick={() => void placeAll.run(...moveSteps(db, ledger, suggestions, today))}
            >
              {isTakingBack ? 'Take it all back' : 'Place them all for me'}
            </button>
          )}
        </section>
      )}
      <SaveError save={placeAll} />
    </>
  )
}

function SuggestionRow({ suggestion, locked }: { suggestion: Suggestion; locked: boolean }) {
  const { db, data, today, readOnly } = useApp()
  const save = useSave()
  const { fromJobId, toJobId, amount, reason } = suggestion
  const job = data.ledger.jobs.find((j) => j.id === (toJobId ?? fromJobId))!
  return (
    <li className="card">
      <button
        className="suggestion"
        aria-label={`${toJobId ? 'Give' : 'Take'} ${formatCents(amount)} ${toJobId ? 'to' : 'back from'} ${job.name}. ${reason}`}
        disabled={readOnly || locked || save.busy}
        onClick={() => void save.run(...moveSteps(db, data.ledger, [suggestion], today))}
      >
        <strong className="chip">{formatCents(amount)}</strong>
        <span>{reason}</span>
      </button>
      <SaveError save={save} />
    </li>
  )
}
