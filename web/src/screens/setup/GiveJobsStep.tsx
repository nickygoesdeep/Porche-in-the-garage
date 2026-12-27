import { summary } from '../../../../core/src/ledger.js'
import { formatCents } from '../../../../core/src/money.js'
import { suggest, type Suggestion } from '../../../../core/src/suggest.js'
import { assignMoney } from '../../../../data/writes.js'
import { useApp } from '../../lib/app.js'
import { freeMoneyTitle, moneyBlocks } from '../../lib/moneyBlocks.js'
import { useSave } from '../../lib/useSave.js'
import { SaveError } from '../../ui/Form.js'
import { Icon } from '../../ui/Icon.js'
import { MoneyMap } from '../../ui/MoneyMap.js'
import { MoveMoney } from '../../ui/MoveMoney.js'
import { Title } from '../../ui/Title.js'
import type { StepProps } from '../Setup.js'

export function GiveJobsStep({ onNext, onBack }: StepProps) {
  const { db, data, today, readOnly, refresh } = useApp()
  const { ledger } = data
  const placeAll = useSave()
  const { noJobYet } = summary(ledger)
  const suggestions = suggest(ledger, today)

  const acceptAll = () =>
    placeAll.run(async (key) => {
      try {
        for (const { fromJobId, toJobId, amount } of suggestions) {
          await assignMoney(db, { fromJobId, toJobId, amount, date: today, key: `${key}:${fromJobId}:${toJobId}` })
        }
      } catch (error) {
        // Some may have been placed, and must not be offered again.
        await refresh()
        throw error
      }
    })

  return (
    <>
      <Title>Give every dollar a job</Title>
      <MoneyMap {...moneyBlocks(ledger)} compact />
      <p className={noJobYet < 0 ? 'standing warning' : 'standing'} aria-live="polite">
        {noJobYet <= 0 && <Icon name={noJobYet === 0 ? 'check' : 'warning'} />}
        <span>{freeMoneyTitle(ledger)}</span>
      </p>
      {suggestions.length > 0 && (
        <section>
          <h2>Suggestions</h2>
          <p className="hint">Tap a block to place it. Nothing moves until you do.</p>
          <ul className="cards two-wide">
            {suggestions.map((s) => (
              <SuggestionRow key={`${s.fromJobId}-${s.toJobId}`} suggestion={s} locked={placeAll.busy} />
            ))}
          </ul>
          <SaveError save={placeAll} />
          {suggestions.length > 1 && (
            <button className="button outline" disabled={readOnly || placeAll.busy} onClick={() => void acceptAll()}>
              {placeAll.canRetry ? 'Try again' : noJobYet < 0 ? 'Take it all back' : 'Place them all for me'}
            </button>
          )}
        </section>
      )}
      {ledger.jobs.length > 0 ? (
        <section className="card" aria-labelledby="move-money">
          <h2 id="move-money">Choose for yourself</h2>
          <MoveMoney />
        </section>
      ) : (
        <p>You don't have any jobs yet. Go back to pick one, or leave this for later.</p>
      )}
      <div className="actions">
        <button className={noJobYet === 0 ? 'button' : 'button outline'} onClick={onNext}>
          {noJobYet === 0 ? 'Continue' : noJobYet > 0 ? `Leave ${formatCents(noJobYet)} for later` : 'Sort this out later'}
        </button>
        <button className="button text" onClick={onBack}>
          Back
        </button>
      </div>
    </>
  )
}

function SuggestionRow({ suggestion, locked }: { suggestion: Suggestion; locked: boolean }) {
  const { db, data, today, readOnly } = useApp()
  const save = useSave()
  const { fromJobId, toJobId, amount, reason } = suggestion
  const job = data.ledger.jobs.find((j) => j.id === (toJobId ?? fromJobId))!
  const accept = () => save.run((key) => assignMoney(db, { fromJobId, toJobId, amount, date: today, key }))
  return (
    <li className="card">
      <button
        className="suggestion"
        aria-label={`${toJobId ? 'Give' : 'Take'} ${formatCents(amount)} ${toJobId ? 'to' : 'back from'} ${job.name}. ${reason}`}
        disabled={readOnly || locked || save.busy}
        onClick={() => void accept()}
      >
        <strong className="chip">{formatCents(amount)}</strong>
        <span>{reason}</span>
      </button>
      <SaveError save={save} />
    </li>
  )
}
