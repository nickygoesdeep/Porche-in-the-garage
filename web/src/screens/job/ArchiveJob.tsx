import { jobAvailable } from '../../../../core/src/ledger.js'
import { formatCents } from '../../../../core/src/money.js'
import type { Job } from '../../../../core/src/types.js'
import { archiveJob, updateJob } from '../../../../data/writes.js'
import { useApp } from '../../lib/app.js'
import { moveSteps } from '../../lib/moveSteps.js'
import { useSave } from '../../lib/useSave.js'
import type { Step } from '../../lib/useWriter.js'
import { SaveError } from '../../ui/Form.js'

/**
 * Puts a job away. An archived job would go on holding its money out of sight, so that goes back to "no job
 * yet" first, and an overspent job has to be covered before it can go.
 */
export function ArchiveJob({ job, onDone, onCancel }: { job: Job; onDone: () => void; onCancel: () => void }) {
  const { db, data, today, readOnly } = useApp()
  const save = useSave()
  const available = jobAvailable(data.ledger, job.id)

  function archive() {
    const emptying =
      available > 0 ? moveSteps(db, data.ledger, [{ fromJobId: job.id, toJobId: null, amount: available }], today) : []
    const steps: Step[] = [...emptying, { set: () => archiveJob(db, job.id, 0) }]
    void save.run(...steps).then((saved) => saved && onDone())
  }

  return (
    <>
      <p>
        {available > 0 && `The ${formatCents(available)} in it goes back to "No job yet", ready for another job. `}
        {available === 0 && "There's no money in it, so nothing moves. "}
        {available < 0
          ? `It's overspent by ${formatCents(-available)}. Cover that first, then you can archive it.`
          : 'What you spent from it stays in your records, and you can bring it back any time.'}
      </p>
      <SaveError save={save} />
      <div className="actions">
        {available >= 0 && (
          <button className="button" disabled={readOnly || save.busy} onClick={archive}>
            {available > 0 ? `Free ${formatCents(available)} and archive` : 'Archive it'}
          </button>
        )}
        <button className="button text" onClick={onCancel}>
          {available < 0 ? 'Close' : 'Cancel'}
        </button>
      </div>
    </>
  )
}

export function BringBack({ job, onDone, onFreed }: { job: Job; onDone: () => void; onFreed: () => void }) {
  const { db, data, today, readOnly } = useApp()
  const save = useSave()
  const available = jobAvailable(data.ledger, job.id)
  const free = () => save.run(...moveSteps(db, data.ledger, [{ fromJobId: job.id, toJobId: null, amount: available }], today)).then((saved) => saved && onFreed())
  const bringBack = () => save.run({ set: () => updateJob(db, job.id, { archived: false }, { today }) }).then((saved) => saved && onDone())
  return (
    <section className="card">
      <p>
        This job is archived, so nothing is suggested for it.
        {available > 0 && ` It still holds ${formatCents(available)}.`}
        {available < 0 && ` It's overspent by ${formatCents(-available)}. Bring it back to cover that.`}
      </p>
      <SaveError save={save} />
      <div className="actions">
        <button className="button outline" disabled={readOnly || save.busy} onClick={() => void bringBack()}>
          Bring it back
        </button>
        {available > 0 && (
          <button className="button outline" disabled={readOnly || save.busy} onClick={() => void free()}>
            Free {formatCents(available)}
          </button>
        )}
      </div>
    </section>
  )
}
