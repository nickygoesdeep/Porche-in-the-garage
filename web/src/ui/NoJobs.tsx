import { useApp } from '../lib/app.js'
import { linkTo } from '../lib/useRoute.js'

/** In place of a way to give money, when no job can take any. */
export function NoJobs() {
  const { jobs } = useApp().data.ledger
  return (
    <section className="card">
      <p>{jobs.length > 0 ? "All your jobs are archived, so there's none to give money to." : "You don't have any jobs yet."} Add one, then come back.</p>
      <div className="actions">
        <a {...linkTo('/jobs')} className="button outline">
          Add a job
        </a>
      </div>
    </section>
  )
}
