import { formatCents } from '../../../core/src/money.js'
import { jobStanding } from '../../../core/src/standing.js'
import type { Job } from '../../../core/src/types.js'
import { useApp } from '../lib/app.js'
import { tileWords } from '../lib/jobWords.js'
import { linkTo } from '../lib/useRoute.js'
import { Icon } from './Icon.js'

/** Long amounts are drawn smaller so that they always fit. */
const sizeOf = (amount: string) => (amount.length <= 8 ? '' : amount.length <= 11 ? ' long' : ' longest')

/** A job as a tile, filled from the bottom as far as it has got. It opens the job, or is `still` on its own page. */
export function JobTile({ job, still = false }: { job: Job; still?: boolean }) {
  const { data, today } = useApp()
  const standing = jobStanding(job, data.ledger, today)
  const { text, tone } = tileWords(job, standing, today)
  const amount = formatCents(standing.available)
  const isShort = standing.state === 'short' || standing.state === 'overdue'
  const className = `tile ${job.kind}${isShort ? ' short' : ''}${tone === 'warning' ? ' warned' : ''}${still ? ' still' : ''}`
  const inside = (
    <>
      {standing.level !== null && standing.level > 0 && <span className="level" style={{ height: `${standing.level}%` }} />}
      <span className="tile-top">
        {!still && <span className="tile-name">{job.name}</span>}
        {still && <span className="tile-name">In this job</span>}
        {tone === 'warning' && <Icon name="warning" />}
      </span>
      <span className="tile-foot">
        <strong className={`tile-amount${sizeOf(amount)}`}>{amount}</strong> <span className="tile-words">{text}</span>
      </span>
    </>
  )
  return still ? (
    <div className={className}>{inside}</div>
  ) : (
    <a {...linkTo(`/jobs/${job.id}`)} className={className}>
      {inside}
    </a>
  )
}
