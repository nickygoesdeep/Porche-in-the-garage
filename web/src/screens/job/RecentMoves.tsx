import { formatDay } from '../../../../core/src/dates.js'
import { formatCents } from '../../../../core/src/money.js'
import type { Job } from '../../../../core/src/types.js'
import { useApp } from '../../lib/app.js'

const MOST = 5

/** The last few times money was moved into or out of a job. */
export function RecentMoves({ job }: { job: Job }) {
  const { data, today } = useApp()
  const { assignments, jobs } = data.ledger
  const moves = assignments
    .filter((a) => a.toJobId === job.id || a.fromJobId === job.id)
    .toSorted((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, MOST)
  if (moves.length === 0) return null
  const nameOf = (id: string | null) => (id === null ? 'No job yet' : (jobs.find((j) => j.id === id)?.name ?? 'another job'))
  return (
    <section>
      <h2>Money moved lately</h2>
      <ul className="rows card">
        {moves.map((a) => {
          const isIn = a.toJobId === job.id
          return (
            <li key={a.id}>
              <span>
                {isIn ? 'In from' : 'Out to'} {nameOf(isIn ? a.fromJobId : a.toJobId)}
                <span className="hint">{formatDay(a.date, today)}</span>
              </span>
              <span className="amount">{formatCents(isIn ? a.amount : -a.amount)}</span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
