import { useState } from 'react'
import { formatDay } from '../../../../core/src/dates.js'
import { formatCents } from '../../../../core/src/money.js'
import { howItWent, judgedPeriod, promiseTitle, type Promise_, type Settled, type Settlement } from '../../../../core/src/promises.js'
import { smallerPromise, type PromiseIdea } from '../../../../core/src/suggestPromise.js'
import { useApp } from '../../lib/app.js'
import { endWords } from '../../lib/promiseWords.js'
import { RadioField } from '../../ui/fields.js'
import { Notices } from '../../ui/Notices.js'
import { Title } from '../../ui/Title.js'
import { Words } from '../../ui/Words.js'
import { StepActions, type Nav } from './StepActions.js'

interface Props {
  nav: Nav
  promise: Promise_
  /** The one settled before it. */
  before: Settled | null
  /** What finishing would record, or null while only the person can say. */
  settled: Settlement | null
  said: 'kept' | 'missed' | null
  onSaid: (said: 'kept' | 'missed' | null) => void
  /** Takes up a smaller promise for this week. */
  onPromise: (idea: PromiseIdea) => void
}

/** How last week's promise went. The person's word counts beside the app's number. */
export function ReviewStep({ nav, promise, before, settled, said, onSaid, onPromise }: Props) {
  const { data, today } = useApp()
  const { ledger } = data
  const [isAsked, setAsked] = useState(false)
  const went = howItWent(promise, ledger, today, { before })
  const { from, to } = judgedPeriod(promise, today)
  const isMissed = settled?.result === 'missed'
  const smaller = isMissed && went ? smallerPromise(promise, went.actual, ledger) : null
  const { line, more } = settled && went ? endWords(promise, went, settled) : {}
  return (
    <>
      <Title>How did your promise go?</Title>
      <Notices />
      <section className="card promise-end" aria-labelledby="last-promise">
        <h2 id="last-promise">{promiseTitle(promise, ledger)}</h2>
        <p className="hint">
          {formatDay(from, today)} to {formatDay(to, today)}
        </p>
        <div role="status">
          {line && <Words said={line} />}
          {more && <p>{more}</p>}
        </div>
        {went === null && (
          <>
            {promise.kind !== 'own_words' && <p>What this was about has since been removed, so the app can't count it.</p>}
            <RadioField
              legend="Did you do it?"
              options={[
                { value: 'kept', label: 'Yes, I kept it' },
                { value: 'missed', label: 'Not this time' },
              ]}
              value={said}
              onChange={onSaid}
              error={isAsked && said === null ? 'Say how it went first.' : undefined}
            />
          </>
        )}
        {went?.result === 'missed' && (
          <button type="button" className="button outline" onClick={() => onSaid(said === 'kept' ? null : 'kept')}>
            {said === 'kept' ? "Use the app's count instead" : 'I did keep it'}
          </button>
        )}
      </section>
      {smaller && (
        <section className="card smaller" aria-labelledby="smaller">
          <h2 id="smaller">Try a smaller one this week?</h2>
          <p>
            {promiseTitle({ ...smaller, text: '' }, ledger)}. {smaller.reason}
          </p>
          <button type="button" className="button outline" onClick={() => onPromise(smaller)}>
            Choose {formatCents(smaller.amount)}
          </button>
        </section>
      )}
      <StepActions nav={{ ...nav, onNext: () => (settled ? nav.onNext() : setAsked(true)) }} />
    </>
  )
}
