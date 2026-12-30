import { useState } from 'react'
import { formatDay } from '../../../../core/src/dates.js'
import { formatCents } from '../../../../core/src/money.js'
import { transferDismissal } from '../../../../core/src/review.js'
import type { Ledger, Txn } from '../../../../core/src/types.js'
import { dismiss } from '../../../../data/suggestions.js'
import { saveTransfer } from '../../../../data/writes.js'
import { useApp } from '../../lib/app.js'
import { joinPlan } from '../../lib/transferFields.js'
import { CHOOSE_JOB, jobStillThere } from '../../lib/txnFields.js'
import { nameOf } from '../../lib/txnWords.js'
import { useLatestSave } from '../../lib/useLatestSave.js'
import { SaveError } from '../../ui/Form.js'
import { JobSelect } from '../../ui/JobSelect.js'

interface Props {
  pair: { out: Txn; in: Txn }
  onDone: (text: string, before: Ledger) => void
}

/** Two rows that look like one move between accounts: join them, or say they aren't. */
export function CheckPair({ pair, onDone }: Props) {
  const { db, data, today, readOnly } = useApp()
  const { ledger } = data
  const { out, in: back } = pair
  const save = useLatestSave()
  const [choice, setChoice] = useState<string | null>(null)
  const [tried, setTried] = useState(false)
  const { plan, outDebtPortion, inDebtPortion, splits } = joinPlan(ledger, out, back, choice ?? undefined)
  const job = jobStillThere(ledger, choice ?? splits[0]?.jobId ?? '')
  const asksJob = plan.jobs === 'any'
  const accountOf = (t: Txn) => ledger.accounts.find((a) => a.id === t.accountId)?.name ?? 'an account'

  function join() {
    setTried(true)
    if (asksJob && job === '') return
    const link = () => saveTransfer(db, { outTxnId: out.id, inTxnId: back.id, outDebtPortion, inDebtPortion, splits, seen: [out, back] })
    void save.run({ set: link }).then((saved) => saved && onDone('Saved as one transfer.', ledger))
  }
  const refuse = () =>
    void save.run({ set: () => dismiss(db, transferDismissal(out.id, back.id)) }).then((saved) => saved && onDone("Kept apart. You won't be asked again.", ledger))

  const side = (t: Txn) => `${nameOf(t)}, ${formatDay(t.date, today)}`
  return (
    <li>
      <h3 data-question tabIndex={-1}>
        {formatCents(back.amount)} from {accountOf(out)} to {accountOf(back)}
      </h3>
      <p className="hint">
        Out: {side(out)}
        <br />
        In: {side(back)}
      </p>
      {inDebtPortion > 0 && <p className="hint">{formatCents(inDebtPortion)} of it comes off the old balance on {accountOf(back)}.</p>}
      {asksJob && (
        <JobSelect label="Which job does the money come from?" value={job} onChange={setChoice} error={tried && job === '' ? CHOOSE_JOB : undefined} />
      )}
      <SaveError save={save} />
      <div className="actions">
        <button className="button outline" disabled={readOnly || save.busy} onClick={join}>
          It's one transfer
        </button>
        <button className="button text" disabled={readOnly || save.busy} onClick={refuse}>
          It isn't
        </button>
      </div>
    </li>
  )
}
