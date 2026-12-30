import { summary } from '../../../core/src/ledger.js'
import { formatCents } from '../../../core/src/money.js'
import { useApp } from '../lib/app.js'
import { linkTo } from '../lib/useRoute.js'
import { GiveMoney } from '../ui/GiveMoney.js'
import { NoJobs } from '../ui/NoJobs.js'
import { Notices } from '../ui/Notices.js'
import { Title } from '../ui/Title.js'

/** Giving leftover money a job, or taking some back, any time after setup. */
export function Give() {
  const { noJobYet } = summary(useApp().data.ledger)
  return (
    <>
      <Title>Give your money jobs</Title>
      <Notices />
      <GiveMoney
        jobsLink
        noJobs={<NoJobs />}
        leave={
          <a {...linkTo('/')} className={noJobYet === 0 ? 'button' : 'button outline'}>
            {noJobYet > 0 ? `Leave ${formatCents(noJobYet)} for later` : 'Back to Home'}
          </a>
        }
      />
    </>
  )
}
