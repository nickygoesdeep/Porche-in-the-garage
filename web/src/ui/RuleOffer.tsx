import { bankNameOf, ruleFor } from '../../../core/src/review.js'
import type { Txn } from '../../../core/src/types.js'
import { setRule } from '../../../data/rules.js'
import { useApp } from '../lib/app.js'
import { useSave } from '../lib/useSave.js'
import { SaveError } from './Form.js'

/** Offers to give a merchant's imports this job from now on. Nothing is remembered unless they say so. */
export function RuleOffer({ txn, jobId, onDone }: { txn: Txn; jobId: string; onDone: (made: boolean) => void }) {
  const { db, data, readOnly } = useApp()
  const save = useSave()
  const merchant = bankNameOf(txn)
  const job = data.ledger.jobs.find((j) => j.id === jobId)
  if (!job) return null
  const old = data.ledger.jobs.find((j) => j.id === ruleFor(data.rules, merchant)?.jobId)
  return (
    <section className="card" aria-label="Always do this?">
      <h2>
        Always put {merchant} in {job.name}?
      </h2>
      <p className="hint">
        Imports from {merchant} will start with {job.name}{old ? ` instead of ${old.name}` : ''}, and you'll still check them. What's here already stays as it is.
      </p>
      {merchant !== txn.merchant && (
        <p className="hint">
          {merchant} is the bank's name for {txn.merchant}, so that's the name we'll look for.
        </p>
      )}
      <SaveError save={save} />
      <div className="actions">
        <button
          className="button outline"
          disabled={readOnly || save.busy}
          onClick={() => void save.run({ set: () => setRule(db, { merchant, jobId }) }).then((saved) => saved && onDone(true))}
        >
          Always do this
        </button>
        <button className="button text" disabled={save.busy} onClick={() => onDone(false)}>
          Not now
        </button>
      </div>
    </section>
  )
}
