import { formatDay } from '../../../../core/src/dates.js'
import { jobStanding } from '../../../../core/src/standing.js'
import { useApp } from '../../lib/app.js'
import { billWords } from '../../lib/jobWords.js'
import { jobsInOrder } from '../../lib/listOrder.js'
import { linkTo } from '../../lib/useRoute.js'
import { Words } from '../../ui/Words.js'

const MOST = 3

/** The bills due soonest, late ones first, each with whether its money is there. */
export function NextBills() {
  const { data, today } = useApp()
  const { ledger } = data
  const bills = jobsInOrder(ledger.jobs.filter((j) => j.kind === 'bill' && !j.archived))
    .map((job) => ({ job, standing: jobStanding(job, ledger, today) }))
    .flatMap(({ job, standing }) => (standing.due === null ? [] : [{ job, standing, due: standing.due }]))
    .toSorted((a, b) => (a.due === b.due ? 0 : a.due < b.due ? -1 : 1))
    .slice(0, MOST)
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
