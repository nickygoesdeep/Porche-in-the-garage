import { summary } from '../../../core/src/ledger.js'
import { formatCents } from '../../../core/src/money.js'
import { useApp } from '../lib/app.js'
import { linkTo } from '../lib/useRoute.js'
import { GiveMoney } from '../ui/GiveMoney.js'
import { Title } from '../ui/Title.js'

/** Giving leftover money a job, or taking some back, any time after setup. */
export function Give() {
  const { noJobYet } = summary(useApp().data.ledger)
  return (
    <>
      <Title>Give every dollar a job</Title>
      <GiveMoney
        jobsLink
        noJobs={
          <p>
            You don't have any jobs yet. <a {...linkTo('/jobs')}>Add one in Jobs</a>, then come back.
          </p>
        }
      />
      <div className="actions">
        <a {...linkTo('/')} className={noJobYet === 0 ? 'button' : 'button outline'}>
          {noJobYet > 0 ? `Leave ${formatCents(noJobYet)} for later` : 'Back to Home'}
        </a>
      </div>
    </>
  )
}
