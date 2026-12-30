import { useMemo, useRef } from 'react'
import { summary } from '../../../core/src/ledger.js'
import { formatCents } from '../../../core/src/money.js'
import { suggest, type Suggestion } from '../../../core/src/suggest.js'
import { exact } from '../lib/amounts.js'
import { useApp } from '../lib/app.js'
import { moveSteps, offersAll } from '../lib/moveSteps.js'
import { withKeys } from '../lib/suggestionKeys.js'
import type { SaidState } from '../lib/useSaid.js'
import { useSave } from '../lib/useSave.js'
import { SaveError } from './Form.js'
import { Icon } from './Icon.js'
import { KindDot } from './KindDot.js'

/** What core suggests doing with the free money, or taking back, one at a time or all at once. `say` is the screen's, since this can go with the last of them. */
export function Suggestions({ say }: Pick<SaidState, 'say'>) {
  const { db, data, today, readOnly } = useApp()
  const { ledger } = data
  const placeAll = useSave()
  const list = useRef<HTMLUListElement>(null)
  // The one that was tapped goes, so focus goes to what now stands in its place.
  const placed = (text: string, at: number) =>
    say(text, () => {
      const left = list.current?.querySelectorAll<HTMLElement>('.suggestion') ?? []
      return left[Math.min(at, left.length - 1)]
    })
  // Kept between renders, since it goes through every row there is.
  const [isTakingBack, suggestions] = useMemo(() => [summary(ledger).noJobYet < 0, suggest(ledger, today)], [ledger, today])
  return (
    <>
      {suggestions.length > 0 && (
        <section className="card">
          <h2>Suggestions</h2>
          <p className="hint">
            {isTakingBack ? 'Tap one to take the money back.' : 'Tap one to place it.'} Nothing moves until you do.
          </p>
          <ul ref={list} className="rows suggestions">
            {withKeys(suggestions).map(({ suggestion, key }, i) => (
              <SuggestionRow key={key} suggestion={suggestion} locked={placeAll.busy} onPlaced={(text) => placed(text, i)} />
            ))}
          </ul>
          {offersAll(suggestions) && (
            <button
              className={isTakingBack ? 'button' : 'button outline'}
              disabled={readOnly || placeAll.busy}
              onClick={() => void placeAll.run(...moveSteps(db, ledger, suggestions, today)).then((saved) => saved && placed(isTakingBack ? 'It is all taken back.' : 'It is all placed.', 0))}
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

function SuggestionRow({ suggestion, locked, onPlaced }: { suggestion: Suggestion; locked: boolean; onPlaced: (text: string) => void }) {
  const { db, data, today, readOnly } = useApp()
  const save = useSave()
  const { fromJobId, toJobId, amount, reason, why } = suggestion
  const job = data.ledger.jobs.find((j) => j.id === (toJobId ?? fromJobId))!
  return (
    <li>
      <button
        className="suggestion"
        aria-label={`${toJobId ? 'Give' : 'Take'} ${formatCents(amount)} ${toJobId ? 'to' : 'back from'} ${job.name}. ${reason}`}
        disabled={readOnly || locked || save.busy}
        onClick={() => void save.run(...moveSteps(db, data.ledger, [suggestion], today)).then((saved) => saved && onPlaced(`${formatCents(amount)} ${toJobId ? 'given to' : 'taken back from'} ${job.name}.`))}
      >
        <span className="suggestion-why">
          <KindDot kind={job.kind} />
          <span>
            {job.name} {why}
          </span>
        </span>{' '}
        <span className="suggestion-amount">
          <strong className="amount">{exact(amount)}</strong>
          <Icon name={toJobId ? 'plus' : 'minus'} />
        </span>
      </button>
      <SaveError save={save} />
    </li>
  )
}
