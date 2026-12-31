import { useMemo } from 'react'
import { shortBills } from '../../../../core/src/checkin.js'
import { formatDay } from '../../../../core/src/dates.js'
import { summary } from '../../../../core/src/ledger.js'
import { formatCents } from '../../../../core/src/money.js'
import { suggest } from '../../../../core/src/suggest.js'
import { useApp } from '../../lib/app.js'
import { offersAll } from '../../lib/moveSteps.js'
import { GiveMoney } from '../../ui/GiveMoney.js'
import { NoJobs } from '../../ui/NoJobs.js'
import { Notices } from '../../ui/Notices.js'
import { Title } from '../../ui/Title.js'
import { Words } from '../../ui/Words.js'
import { StepActions, type Nav } from './StepActions.js'

/** Bills that are soon and short, then giving the free money jobs. What is left can wait. */
export function AssignStep({ nav }: { nav: Nav }) {
  const { data, today } = useApp()
  const { ledger } = data
  const { noJobYet } = summary(ledger)
  const bills = shortBills(ledger, today)
  const leave = noJobYet > 0 ? `Leave ${formatCents(noJobYet)} for later` : noJobYet < 0 ? 'Sort this out later' : undefined
  // "Take it all back" is the filled button while it shows. Kept between renders, since it goes through every row there is.
  const isTakingAllBack = useMemo(() => noJobYet < 0 && offersAll(suggest(ledger, today)), [noJobYet, ledger, today])
  return (
    <>
      <Title>Give your money jobs</Title>
      <Notices />
      <GiveMoney
        noJobs={<NoJobs />}
        bills={
          bills.length > 0 && (
            <section className="card" aria-labelledby="short-bills">
              <h2 id="short-bills">Bills coming up</h2>
              <ul className="rows bills">
                {bills.map(({ job, due, short }) => (
                  <li key={job.id}>
                    <span>
                      {job.name}
                      <span className="hint">
                        {due < today ? 'Was due' : 'Due'} {formatDay(due, today)}
                      </span>
                    </span>
                    <Words said={{ text: `${formatCents(short)} short`, tone: due < today ? 'warning' : 'soon' }} />
                  </li>
                ))}
              </ul>
              {noJobYet <= 0 && <p className="hint">There is no free money for these now. You can move some from another job below.</p>}
            </section>
          )
        }
      />
      <StepActions nav={nav} leave={leave} quiet={isTakingAllBack} />
    </>
  )
}
