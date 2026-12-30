import type { ReactNode } from 'react'
import { summary } from '../../../core/src/ledger.js'
import { formatCents } from '../../../core/src/money.js'
import { useApp } from '../lib/app.js'
import { everyDollarHasAJob, freeMoneyTitle, holdsMoney, moneyBlocks } from '../lib/moneyBlocks.js'
import { useSaid } from '../lib/useSaid.js'
import { Figure } from './Figure.js'
import { Icon } from './Icon.js'
import { MoneyMap } from './MoneyMap.js'
import { MoveMoney } from './MoveMoney.js'
import { Said } from './Said.js'
import { Suggestions } from './Suggestions.js'

interface Props {
  noJobs: ReactNode
  jobsLink?: boolean
  /** Bills that are soon and short, under the map. */
  bills?: ReactNode
  /** The way on. With it the screen has a second column on a desktop. */
  leave?: ReactNode
}

/** Giving money its jobs: where it stands, the suggestions, and choosing for yourself. In setup and after it. */
export function GiveMoney({ noJobs, jobsLink = false, bills, leave }: Props) {
  const { ledger } = useApp().data
  const { noJobYet } = summary(ledger)
  const { said, say } = useSaid()
  const isTooMuch = noJobYet < 0
  const hasOpen = ledger.jobs.some((j) => !j.archived)
  const { items, overspent } = moneyBlocks(ledger)
  const map = (items.length > 0 || overspent.length > 0) && <MoneyMap items={items} overspent={overspent} place="give" jobsLink={jobsLink} />
  const suggestions = <Suggestions say={say} />
  const first = (
    <>
      <div className={isTooMuch ? 'card too-much' : 'card free-panel'}>
        {/* Always there, so that a change in it is read out. */}
        <div className={isTooMuch ? 'standing bad' : 'standing'} aria-live="polite">
          {noJobYet > 0 ? (
            <Figure amount={formatCents(noJobYet)}>has no job yet</Figure>
          ) : (
            <>
              {isTooMuch && <Icon name="warning" />}
              {everyDollarHasAJob(ledger) && <Icon name="check" />}
              <span>{freeMoneyTitle(ledger)}</span>
            </>
          )}
        </div>
        {isTooMuch ? suggestions : map}
      </div>
      {isTooMuch && map && <div className="card">{map}</div>}
      {bills}
      {!isTooMuch && suggestions}
      {!hasOpen && noJobs}
    </>
  )
  // An archived job takes no money, but any still in one can come back out.
  const choose = (hasOpen || holdsMoney(ledger)) && (
    <section className="card" aria-labelledby="move-money">
      <h2 id="move-money">Choose for yourself</h2>
      <MoveMoney quiet onSaved={() => say('Money moved.')} />
    </section>
  )
  return (
    <>
      <Said said={said} />
      {leave ? (
        <div className="columns">
          <div className="column">{first}</div>
          <div className="column">
            {choose}
            {leave}
          </div>
        </div>
      ) : (
        <>
          {first}
          {choose}
        </>
      )}
    </>
  )
}
