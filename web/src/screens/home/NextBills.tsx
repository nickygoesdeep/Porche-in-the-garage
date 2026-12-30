import { formatDay } from '../../../../core/src/dates.js'
import { jobStanding } from '../../../../core/src/standing.js'
import type { Job } from '../../../../core/src/types.js'
import { useApp } from '../../lib/app.js'
import { billWords } from '../../lib/jobWords.js'
import { linkTo } from '../../lib/useRoute.js'
import { Words } from '../../ui/Words.js'

/** The bills due soonest, each with whether its money is there. */
export function NextBills({ bills }: { bills: Job[] }) {
  const { data, today } = useApp()
  return (
    <ul className="bills">
      {bills.map((job) => {
        const standing = jobStanding(job, data.ledger, today)
        return (
          <li key={job.id}>
            <a {...linkTo(`/jobs/${job.id}`)}>
              <span>
                <span>{job.name}</span> {standing.due && <span className="hint">{formatDay(standing.due, today)}</span>}
              </span>{' '}
              <Words said={billWords(standing)} />
            </a>
          </li>
        )
      })}
    </ul>
  )
}
