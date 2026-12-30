import type { ReactNode } from 'react'
import { summary } from '../../../core/src/ledger.js'
import { useApp } from '../lib/app.js'
import { everyDollarHasAJob, freeMoneyTitle, holdsMoney, moneyBlocks } from '../lib/moneyBlocks.js'
import { useSaid } from '../lib/useSaid.js'
import { Icon } from './Icon.js'
import { MoneyMap } from './MoneyMap.js'
import { MoveMoney } from './MoveMoney.js'
import { Said } from './Said.js'
import { Suggestions } from './Suggestions.js'

/** Giving every dollar a job: where it stands, the suggestions, and choosing for yourself. In setup and after it. */
export function GiveMoney({ noJobs, jobsLink = false }: { noJobs: ReactNode; jobsLink?: boolean }) {
  const { ledger } = useApp().data
  const { noJobYet } = summary(ledger)
  const { said, say } = useSaid()
  const hasOpen = ledger.jobs.some((j) => !j.archived)
  return (
    <>
      <MoneyMap {...moneyBlocks(ledger)} place="give" jobsLink={jobsLink} />
      <p className={noJobYet < 0 ? 'standing warning' : 'standing'} aria-live="polite">
        {noJobYet < 0 && <Icon name="warning" />}
        {everyDollarHasAJob(ledger) && <Icon name="check" />}
        <span>{freeMoneyTitle(ledger)}</span>
      </p>
      <Said said={said} />
      <Suggestions say={say} />
      {!hasOpen && noJobs}
      {/* An archived job takes no money, but any still in one can come back out. */}
      {(hasOpen || holdsMoney(ledger)) && (
        <section className="card" aria-labelledby="move-money">
          <h2 id="move-money">Choose for yourself</h2>
          <MoveMoney quiet onSaved={() => say('Money moved.')} />
        </section>
      )}
    </>
  )
}
