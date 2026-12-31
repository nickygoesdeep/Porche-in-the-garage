import { jobStanding } from '../../../core/src/standing.js'
import type { Job } from '../../../core/src/types.js'
import { exact } from '../lib/amounts.js'
import { useApp } from '../lib/app.js'
import { jobWords } from '../lib/jobWords.js'
import { linkTo } from '../lib/useRoute.js'
import { Meter } from './Meter.js'
import { Words } from './Words.js'

/** A job in a list: what it holds, how full it is and where it stands. The row opens it, and an overspent one has a second way in, to cover it. An archived one has to be brought back first. */
export function JobLine({ job }: { job: Job }) {
  const { data, today } = useApp()
  const standing = jobStanding(job, data.ledger, today)
  const link = linkTo(`/jobs/${job.id}`)
  return (
    <li className="job-line">
      <a {...link}>
        <strong className="job-name">{job.name}</strong> <span className="amount">{exact(standing.available)}</span>{' '}
        <Meter level={standing.level} kind={job.kind} /> <Words said={jobWords(job, standing, today)} />
      </a>
      {standing.overspent && !job.archived && (
        <a {...link} className="button text cover" aria-label={`Cover it: ${job.name}`}>
          Cover it
        </a>
      )}
    </li>
  )
}
