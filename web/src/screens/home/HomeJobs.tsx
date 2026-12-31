import { useId } from 'react'
import type { Job } from '../../../../core/src/types.js'
import { useApp } from '../../lib/app.js'
import { homeJobs } from '../../lib/homeJobs.js'
import { useIsWide } from '../../lib/useIsWide.js'
import { linkTo } from '../../lib/useRoute.js'
import { JobLine } from '../../ui/JobLine.js'
import { NextBills } from './NextBills.js'

/** On a phone the jobs that need attention, or else the next bills. On a desktop every job, or those to look at when there are many. */
export function HomeJobs() {
  const { data, today } = useApp()
  const id = useId()
  const isWide = useIsWide()
  const { attention, nextBills, wide, isPart } = homeJobs(data.ledger, today)
  const jobs = isWide ? wide : attention
  if (jobs.length === 0 && (isWide || nextBills.length === 0)) return null
  const title = isWide ? (isPart ? 'Jobs to look at' : 'Jobs') : jobs.length > 0 ? 'Needs attention' : 'Next bills'
  return (
    <section className="card listed" aria-labelledby={id}>
      <div className="list-head">
        <h2 id={id}>{title}</h2>
        {(!isWide || isPart) && (
          <a {...linkTo('/jobs')} className="button text">
            See all jobs
          </a>
        )}
      </div>
      {jobs.length > 0 ? <JobLines jobs={jobs} /> : <NextBills bills={nextBills} />}
    </section>
  )
}

const JobLines = ({ jobs }: { jobs: Job[] }) => (
  <ul className="job-lines">
    {jobs.map((job) => (
      <JobLine key={job.id} job={job} />
    ))}
  </ul>
)
