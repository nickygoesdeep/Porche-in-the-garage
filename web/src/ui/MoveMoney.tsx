import { useState } from 'react'
import { canAssign, jobAvailable, summary } from '../../../core/src/ledger.js'
import { formatCents } from '../../../core/src/money.js'
import { assignMoney } from '../../../data/writes.js'
import { useApp } from '../lib/app.js'
import { jobsInOrder } from '../lib/listOrder.js'
import { moneyText, readMoney } from '../lib/typedMoney.js'
import { useSave } from '../lib/useSave.js'
import { SelectField, TextField } from './fields.js'
import { Form } from './Form.js'

/** The choice for money with no job. Job ids are never this. */
const FREE = 'free'
const jobIdOf = (choice: string) => (choice === FREE ? null : choice)

/** Moves any amount from the free money to a job, between jobs, or back. */
export function MoveMoney() {
  const { db, data, today } = useApp()
  const { ledger } = data
  const save = useSave()
  const [from, setFrom] = useState(FREE)
  const [to, setTo] = useState('')
  const [amount, setAmount] = useState('')
  const [errors, setErrors] = useState<{ to?: string; amount?: string }>({})

  const jobs = jobsInOrder(ledger.jobs).filter((j) => !j.archived)
  const holding = jobsInOrder(ledger.jobs).filter((j) => jobAvailable(ledger, j.id) > 0)
  const giver = holding.find((j) => j.id === from)
  const most = giver ? jobAvailable(ledger, giver.id) : Math.max(0, summary(ledger).noJobYet)

  function submit(): boolean {
    const read = readMoney(amount)
    const move = { fromJobId: giver?.id ?? null, toJobId: jobIdOf(to), amount: 'cents' in read ? read.cents : 0 }
    const found: typeof errors = {}
    if (to === '' || move.toJobId === move.fromJobId) found.to = 'Choose where it goes.'
    if ('problem' in read) found.amount = read.problem
    else if (read.cents === 0) found.amount = 'Type an amount above $0.'
    else if (!found.to && !canAssign(ledger, move)) found.amount = `There is ${formatCents(most)} to move.`
    setErrors(found)
    if (found.to || found.amount) return false
    void save
      .run((key) => assignMoney(db, { ...move, date: today, key }))
      .then((saved) => {
        if (!saved) return
        setFrom(FREE)
        setTo('')
        setAmount('')
      })
    return true
  }

  const useAll = (
    <button type="button" className="button text" onClick={() => setAmount(moneyText(most))}>
      All of it
    </button>
  )
  return (
    <Form save={save} submit="Move money" onSubmit={submit} quiet actions={useAll}>
      <div className="field-row">
        <SelectField label="From" value={giver ? from : FREE} onChange={setFrom}>
          <option value={FREE}>No job yet ({formatCents(summary(ledger).noJobYet)})</option>
          {holding.map((j) => (
            <option key={j.id} value={j.id}>
              {j.name} ({formatCents(jobAvailable(ledger, j.id))})
            </option>
          ))}
        </SelectField>
        <SelectField label="To" value={to} onChange={setTo} error={errors.to}>
          <option value="">Choose a job</option>
          {giver && <option value={FREE}>No job yet</option>}
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.name}
            </option>
          ))}
        </SelectField>
      </div>
      <TextField label="Amount" type="money" value={amount} onChange={setAmount} error={errors.amount} />
    </Form>
  )
}
