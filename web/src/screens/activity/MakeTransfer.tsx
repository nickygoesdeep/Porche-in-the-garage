import { useState } from 'react'
import { withNew } from '../../../../core/src/changes.js'
import { formatDay } from '../../../../core/src/dates.js'
import { accountsInOrder } from '../../../../core/src/listOrder.js'
import { formatCents } from '../../../../core/src/money.js'
import type { Ledger, Txn } from '../../../../core/src/types.js'
import { addTxns, saveTransfer, WriteError } from '../../../../data/writes.js'
import { useApp } from '../../lib/app.js'
import { asTransfer, defaultName } from '../../lib/transferFields.js'
import { CHOOSE_JOB, jobStillThere } from '../../lib/txnFields.js'
import type { Step } from '../../lib/useWriter.js'
import { useSave } from '../../lib/useSave.js'
import { CheckField, SelectField } from '../../ui/fields.js'
import { Form } from '../../ui/Form.js'
import { JobSelect } from '../../ui/JobSelect.js'
import { OnSameDay } from '../../ui/OnSameDay.js'

/** Says that a row is half of a move to or from another account: joins it to the other half, or adds that first. */
export function MakeTransfer({ txn, onSaved, onCancel }: { txn: Txn; onSaved: (before: Ledger) => void; onCancel: () => void }) {
  const { db, data, today } = useApp()
  const { ledger } = data
  const save = useSave()
  const [otherId, setOther] = useState('')
  const [choice, setChoice] = useState<string | null>(null)
  const [inStart, setInStart] = useState<boolean>()
  const [tried, setTried] = useState(false)
  const isOut = txn.amount < 0
  const other = ledger.accounts.find((a) => a.id === otherId)
  const move = other ? asTransfer(ledger, txn, otherId, choice ?? undefined, inStart) : null
  const suggested = move?.splits[0]?.jobId ?? ''
  const job = jobStillThere(ledger, choice ?? suggested)
  const asksJob = move?.plan.jobs === 'any'

  function submit(): boolean {
    setTried(true)
    if (!move || (asksJob && job === '')) return false
    const { partner, otherCounts, outDebtPortion, inDebtPortion, splits } = move
    const link = (half: Txn) => {
      const [out, back] = isOut ? [txn, half] : [half, txn]
      return saveTransfer(db, { outTxnId: out.id, inTxnId: back.id, outDebtPortion, inDebtPortion, splits, seen: [out, back] })
    }
    const steps: Step[] = []
    if (partner) steps.push({ set: () => link(partner) })
    else {
      const words = defaultName(ledger, isOut ? otherId : txn.accountId)
      const row = { accountId: otherId, date: txn.date, amount: -txn.amount, description: words, merchant: words, confirmed: true, counted: otherCounts }
      let added: Txn | null = null
      steps.push(async (key) => {
        const [id] = await addTxns(db, [row], key)
        if (id) added = { ...withNew(ledger, row).txns.at(-1)!, ...row, id }
      })
      // If its reply was lost it is there, but not under a name known here. The pair is then suggested instead.
      steps.push({ set: () => (added ? link(added) : Promise.reject(new WriteError('partly_saved'))) })
    }
    void save.run(...steps).then((saved) => saved && onSaved(ledger))
    return true
  }

  return (
    <Form
      save={save}
      submit="Save as a transfer"
      onSubmit={submit}
      actions={
        <button type="button" className="button text" onClick={onCancel}>
          Cancel
        </button>
      }
    >
      <SelectField
        label={isOut ? 'Which account did it go to?' : 'Which account did it come from?'}
        value={otherId}
        onChange={(id) => (setOther(id), setChoice(null), setInStart(undefined))}
        error={tried && !other ? 'Choose an account.' : undefined}
      >
        <option value="">Choose an account</option>
        {accountsInOrder(ledger.accounts).filter((a) => !a.archived && a.id !== txn.accountId).map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </SelectField>
      {other && move && (
        <p>
          {move.partner
            ? `${other.name} has the other side already, from ${formatDay(move.partner.date, today)}. They'll be joined into one.`
            : `The other side isn't in ${other.name} yet, so ${formatCents(Math.abs(txn.amount))} ${isOut ? 'in' : 'out'} will be added there. If it's in a bank file you import later, we'll point it out so it isn't added twice.`}
        </p>
      )}
      {other && move?.asksIfInStart && (
        <CheckField label={`It was already in the balance ${other.name} started with`} checked={!move.otherCounts} onChange={setInStart} />
      )}
      {other && move && !move.partner && (
        <OnSameDay after={withNew(ledger, { accountId: otherId, date: txn.date, amount: -txn.amount, counted: move.otherCounts })} />
      )}
      {move && move.inDebtPortion > 0 && <p className="hint">{formatCents(move.inDebtPortion)} of it comes off the old balance.</p>}
      {asksJob && (
        <JobSelect label="Which job does the money come from?" value={job} onChange={setChoice} error={tried && job === '' ? CHOOSE_JOB : undefined} />
      )}
    </Form>
  )
}
