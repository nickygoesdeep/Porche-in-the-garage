import { useState } from 'react'
import { formatDay } from '../../../../core/src/dates.js'
import { formatCents } from '../../../../core/src/money.js'
import { repeatDismissal, ruleFor, type RepeatingPayment } from '../../../../core/src/review.js'
import type { Ledger } from '../../../../core/src/types.js'
import { addJob } from '../../../../data/jobs.js'
import { setRule } from '../../../../data/rules.js'
import { dismiss } from '../../../../data/suggestions.js'
import { WriteError } from '../../../../data/writes.js'
import { useApp } from '../../lib/app.js'
import { emptyJobFields, readJobFields, type JobErrors, type JobFields } from '../../lib/jobFields.js'
import { moneyText } from '../../lib/typedMoney.js'
import { usePanel } from '../../lib/usePanel.js'
import { useSave } from '../../lib/useSave.js'
import type { Step } from '../../lib/useWriter.js'
import { CheckField, TextField } from '../../ui/fields.js'
import { Form, SaveError } from '../../ui/Form.js'
import { JobFormFields, REPEATS } from '../../ui/JobFormFields.js'
import { Panel } from '../../ui/Panel.js'

interface Props {
  bill: RepeatingPayment
  onDone: (text: string, before: Ledger) => void
}

/** A payment that keeps coming back: make it a bill, with everything editable first, or say it isn't one. */
export function CheckBill({ bill, onDone }: Props) {
  const { db, data, today, readOnly } = useApp()
  const { ledger, rules } = data
  const { merchant, amount, repeat, nextDate } = bill
  const save = useSave()
  const panel = usePanel<string>()
  const [typed, setTyped] = useState<Partial<JobFields>>({})
  const [always, setAlways] = useState(false)
  const [errors, setErrors] = useState<JobErrors>({})
  const fields: JobFields = { ...emptyJobFields({ kind: 'bill', name: merchant, amount: moneyText(amount), due: nextDate, repeat }), ...typed }
  const change = (part: Partial<JobFields>) => setTyped((before) => ({ ...before, ...part }))
  const settle: Step = { set: () => dismiss(db, repeatDismissal(bill)) }
  const oldRule = ledger.jobs.find((j) => j.id === ruleFor(rules, merchant)?.jobId)

  const refuse = () => void save.run(settle).then((saved) => saved && onDone("Not a bill, then. You won't be asked again.", ledger))
  function submit(): boolean {
    const read = readJobFields(fields)
    setErrors('errors' in read ? read.errors : {})
    if ('errors' in read) return false
    let jobId: string | null = null
    const steps: Step[] = [async (key) => (jobId = (await addJob(db, read.value, key)).id), settle]
    // If the bill's reply was lost it is there, but which one isn't known here.
    if (always) steps.push({ set: () => (jobId ? setRule(db, { merchant, jobId }) : Promise.reject(new WriteError('partly_saved'))) })
    void save.run(...steps).then((saved) => saved && onDone(`${read.value.name} is a bill now. It has no money yet.`, ledger))
    return true
  }

  return (
    <li className="card">
      <div className="row">
        <h3 data-question tabIndex={-1}>
          {merchant}
        </h3>
        <span className="amount">{formatCents(amount)}</span>
      </div>
      <p className="hint">
        {REPEATS[repeat]}, next around {formatDay(nextDate, today)}
      </p>
      {panel.open === null && <SaveError save={save} />}
      <div className="actions">
        <button {...panel.opener(`bill-${merchant}`)} className="button outline" disabled={readOnly || save.busy}>
          Make it a bill
        </button>
        <button className="button text" disabled={readOnly || save.busy} onClick={refuse}>
          Not a bill
        </button>
      </div>
      {panel.open !== null && (
        <Panel title="A new bill">
          <Form
            save={save}
            submit="Add this bill"
            onSubmit={submit}
            actions={
              <button type="button" className="button text" onClick={() => panel.show(null)}>
                Cancel
              </button>
            }
          >
            <TextField label="Name" value={fields.name} onChange={(name) => change({ name })} error={errors.name} />
            <JobFormFields fields={fields} errors={errors} onChange={change} />
            <CheckField
              label={`Always put ${merchant} in this bill when I import${oldRule ? `, instead of ${oldRule.name}` : ''}`}
              checked={always}
              onChange={setAlways}
            />
          </Form>
        </Panel>
      )}
    </li>
  )
}
