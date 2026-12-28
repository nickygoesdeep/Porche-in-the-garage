import { formatDay } from '../../../../core/src/dates.js'
import type { Overview } from '../../../../core/src/overview.js'
import { useApp } from '../../lib/app.js'
import { billWords } from '../../lib/jobWords.js'
import { linkTo } from '../../lib/useRoute.js'
import { Words } from '../../ui/Words.js'

/** The bills due soonest, late ones first, each with whether its money is there. */
export function NextBills({ bills }: { bills: Overview['nextBills'] }) {
  const { today } = useApp()
  if (bills.length === 0) return null
  return (
    <section aria-labelledby="next-bills">
      <h2 id="next-bills" className="unseen">
        Next bills
      </h2>
      <ul className="bills">
        {bills.map(({ job, standing, due }) => (
          <li key={job.id}>
            <a {...linkTo(`/jobs/${job.id}`)} className="card">
              <strong className="bill-name">{job.name}</strong>
              <span className="hint">{formatDay(due, today)}</span>
              <Words said={billWords(standing)} />
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}
