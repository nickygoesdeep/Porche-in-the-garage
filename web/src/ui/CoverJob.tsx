import { jobAvailable } from '../../../core/src/ledger.js'
import { formatCents } from '../../../core/src/money.js'
import type { Job } from '../../../core/src/types.js'
import { useApp } from '../lib/app.js'
import { moneyText } from '../lib/typedMoney.js'
import { MoveMoney } from './MoveMoney.js'

/** Covers what a job is overspent by, starting from the whole of it. */
export function CoverJob({ job, onSaved, onCancel }: { job: Job; onSaved: () => void; onCancel: () => void }) {
  const available = jobAvailable(useApp().data.ledger, job.id)
  return (
    <>
      <p className="hint">
        {available < 0
          ? `From "No job yet", your free money stays the same, because this has already been taken out of it. From another job, your free money goes up by ${formatCents(-available)}.`
          : "It isn't overspent any more."}
      </p>
      <MoveMoney start={{ to: job.id, amount: moneyText(available) }} onSaved={onSaved} onCancel={onCancel} />
    </>
  )
}
