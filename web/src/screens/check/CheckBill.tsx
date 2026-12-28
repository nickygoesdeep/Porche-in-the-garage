import { useState } from 'react'
import { formatDay } from '../../../../core/src/dates.js'
import { cutTo, MOST_NAME } from '../../../../core/src/limits.js'
import { formatCents } from '../../../../core/src/money.js'
import { oneBankName, repeatDismissal, ruleFor, type RepeatingPayment } from '../../../../core/src/review.js'
import type { Ledger } from '../../../../core/src/types.js'
import { acceptBill, dismiss } from '../../../../data/suggestions.js'
import { useApp } from '../../lib/app.js'
import { emptyJobFields, readJobFields, type JobErrors, type JobFields } from '../../lib/jobFields.js'
import { moneyText } from '../../lib/typedMoney.js'
import { usePanel } from '../../lib/usePanel.js'
import { useSave } from '../../lib/useSave.js'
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
  const fields: JobFields = { ...emptyJobFields({ kind: 'bill', name: cutTo(merchant, MOST_NAME), amount: moneyText(amount), due: nextDate, repeat }), ...typed }
  const change = (part: Partial<JobFields>) => setTyped((before) => ({ ...before, ...part }))
  const suggestion = repeatDismissal(bill)
  const bankName = oneBankName(ledger.txns.filter((t) => t.merchant.trim().toLowerCase() === merchant.trim().toLowerCase()))
  const oldRule = ledger.jobs.find((j) => bankName !== null && j.id === ruleFor(rules, bankName)?.jobId)

  const refuse = () => void save.run({ set: () => dismiss(db, suggestion) }).then((saved) => saved && onDone("Not a bill, then. You won't be asked again.", ledger))
  function submit(): boolean {
    const read = readJobFields(fields)
    setErrors('errors' in read ? read.errors : {})
    if ('errors' in read) return false
    const rule = always ? bankName : null
    void save.run((key) => acceptBill(db, { job: read.value, suggestion, rule }, key)).then((saved) => saved && onDone(`${read.value.name} is a bill now. It has no money yet.`, ledger))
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
            {bankName && (
              <CheckField
                label={`Always put ${bankName} in this bill when I import${oldRule ? `, instead of ${oldRule.name}` : ''}`}
                checked={always}
                onChange={setAlways}
              />
            )}
          </Form>
        </Panel>
      )}
    </li>
  )
}
