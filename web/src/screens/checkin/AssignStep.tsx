import { shortBills } from '../../../../core/src/checkin.js'
import { formatDay } from '../../../../core/src/dates.js'
import { summary } from '../../../../core/src/ledger.js'
import { formatCents } from '../../../../core/src/money.js'
import { useApp } from '../../lib/app.js'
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
  return (
    <>
      <Title>Give every dollar a job</Title>
      <Notices />
      {bills.length > 0 && (
        <section aria-labelledby="short-bills">
          <h2 id="short-bills">Bills coming up</h2>
          <ul className="card rows">
            {bills.map(({ job, due, short }) => (
              <li key={job.id}>
                <span>
                  <strong>{job.name}</strong>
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
      )}
      <GiveMoney noJobs={<NoJobs />} />
      <StepActions nav={nav} leave={leave} />
    </>
  )
}
