import { useState } from 'react'
import { formatDay } from '../../../../core/src/dates.js'
import { formatCents } from '../../../../core/src/money.js'
import { billStatus, dueAfterNext } from '../../../../core/src/shortfall.js'
import type { Job } from '../../../../core/src/types.js'
import { markBillPaid, markBillUnpaid } from '../../../../data/writes.js'
import { useApp } from '../../lib/app.js'
import { useSave } from '../../lib/useSave.js'
import { SaveError } from '../../ui/Form.js'

/** When a bill is due next, and saying whether it is paid. `onSaving` runs as a new change begins. */
export function BillDates({ job, onSaving }: { job: Job; onSaving: () => void }) {
  const { db, data, today, readOnly } = useApp()
  const save = useSave()
  const [undone, setUndone] = useState<string | null>(null)
  const { nextDue, paidToward, lastSettled } = billStatus(job, data.ledger)
  const then = dueAfterNext(job, data.ledger)
  const day = (date: string) => formatDay(date, today)
  if (job.dueDate === null) return null

  /** They said it was paid, rather than its payments showing it. */
  const saidPaid = lastSettled !== null && job.paidThrough !== null && lastSettled <= job.paidThrough ? lastSettled : null
  const stillPaid = undone !== null && saidPaid === null && lastSettled !== null && lastSettled >= undone

  function mark(due: string, paid: boolean) {
    onSaving()
    setUndone(null)
    const set = () => (paid ? markBillPaid(db, job.id, due) : markBillUnpaid(db, job.id, due))
    void save.run({ set }).then((saved) => setUndone(saved && !paid ? due : null))
  }

  return (
    <section className="card" aria-labelledby="bill-dates">
      <h2 id="bill-dates">{nextDue === null ? 'Paid' : nextDue < today ? 'Overdue' : 'Next due'}</h2>
      <div aria-live="polite">
        {nextDue !== null && (
          <p>
            <strong className="due">{day(nextDue)}</strong>
            {then && `, then ${day(then)}`}
          </p>
        )}
        {paidToward > 0 && <p>{formatCents(paidToward)} paid toward it so far.</p>}
        {lastSettled !== null && <p className="hint">The one for {day(lastSettled)} is paid.</p>}
        {stillPaid && <p className="hint">It still counts as paid, because the payments from this job cover it.</p>}
      </div>
      <SaveError save={save} />
      <div className="job-actions">
        {nextDue !== null && (
          <button className="button outline" disabled={readOnly || save.busy} onClick={() => mark(nextDue, true)}>
            Mark {day(nextDue)} as paid
          </button>
        )}
        {saidPaid !== null && (
          <button className="button outline" disabled={readOnly || save.busy} onClick={() => mark(saidPaid, false)}>
            Mark {day(saidPaid)} as not paid
          </button>
        )}
      </div>
      <p className="hint">This only changes the dates. No money moves.</p>
    </section>
  )
}
