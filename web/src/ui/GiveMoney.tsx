import type { ReactNode } from 'react'
import { summary } from '../../../core/src/ledger.js'
import { useApp } from '../lib/app.js'
import { everyDollarHasAJob, freeMoneyTitle, moneyBlocks } from '../lib/moneyBlocks.js'
import { Icon } from './Icon.js'
import { MoneyMap } from './MoneyMap.js'
import { MoveMoney } from './MoveMoney.js'
import { Suggestions } from './Suggestions.js'

/** Giving every dollar a job: where it stands, the suggestions, and choosing for yourself. In setup and after it. */
export function GiveMoney({ noJobs, jobsLink = false }: { noJobs: ReactNode; jobsLink?: boolean }) {
  const { ledger } = useApp().data
  const { noJobYet } = summary(ledger)
  return (
    <>
      <MoneyMap {...moneyBlocks(ledger)} compact jobsLink={jobsLink} />
      <p className={noJobYet < 0 ? 'standing warning' : 'standing'} aria-live="polite">
        {noJobYet < 0 && <Icon name="warning" />}
        {everyDollarHasAJob(ledger) && <Icon name="check" />}
        <span>{freeMoneyTitle(ledger)}</span>
      </p>
      <Suggestions />
      {ledger.jobs.length > 0 ? (
        <section className="card" aria-labelledby="move-money">
          <h2 id="move-money">Choose for yourself</h2>
          <MoveMoney />
        </section>
      ) : (
        noJobs
      )}
    </>
  )
}
