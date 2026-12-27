import { useState } from 'react'
import { availableIn, canAssign, jobAvailable, mostToMove, summary } from '../../../core/src/ledger.js'
import { jobsInOrder } from '../../../core/src/listOrder.js'
import { formatCents } from '../../../core/src/money.js'
import { useApp } from '../lib/app.js'
import { moveSteps } from '../lib/moveSteps.js'
import { moneyText, readMoney } from '../lib/typedMoney.js'
import { useSave } from '../lib/useSave.js'
import { SelectField, TextField } from './fields.js'
import { Form } from './Form.js'

/** The choice for money with no job. Job ids are never this. */
const FREE = 'free'
const jobIdOf = (choice: string) => (choice === FREE ? null : choice)

interface Props {
  /** What is chosen to begin with: job ids, and an amount as text. Afterwards only the person changes it. */
  start?: { from?: string; to?: string; amount?: string }
  /** Runs once a move is saved. */
  onSaved?: () => void
  onCancel?: () => void
  /** Another button on the page is the main one. */
  quiet?: boolean
}

/** Moves any amount from the free money to a job, between jobs, or back. */
export function MoveMoney({ start = {}, onSaved, onCancel, quiet }: Props) {
  const { db, data, today } = useApp()
  const { ledger } = data
  const save = useSave()
  const [from, setFrom] = useState(start.from ?? FREE)
  const [to, setTo] = useState(start.to ?? '')
  const [amount, setAmount] = useState(start.amount ?? '')
  const [errors, setErrors] = useState<{ from?: string; to?: string; amount?: string }>({})

  const jobs = jobsInOrder(ledger.jobs).filter((j) => !j.archived)
  const holding = jobsInOrder(ledger.jobs).filter((j) => jobAvailable(ledger, j.id) > 0)
  const nameOf = (id: string) => ledger.jobs.find((j) => j.id === id)?.name
  // Both choices stay as they were made. Another device may have emptied or removed the job since.
  const isEmptied = from !== FREE && !holding.some((j) => j.id === from)
  const isGone = to !== '' && to !== FREE && !jobs.some((j) => j.id === to)
  const most = isEmptied ? 0 : mostToMove(ledger, jobIdOf(from), to === '' || isGone ? null : jobIdOf(to))
  const emptied = isEmptied ? `${nameOf(from) ?? 'That job'} has nothing left to move. Choose where the money comes from.` : undefined

  function submit(): boolean {
    const read = readMoney(amount)
    const move = { fromJobId: jobIdOf(from), toJobId: jobIdOf(to), amount: 'cents' in read ? read.cents : 0 }
    const found: typeof errors = {}
    if (emptied) found.from = emptied
    if (to === '' || isGone || to === from) found.to = 'Choose where it goes.'
    if ('problem' in read) found.amount = read.problem
    else if (read.cents === 0) found.amount = 'Type an amount above $0.'
    else if (!found.from && !found.to && !canAssign(ledger, move)) found.amount = `There is ${formatCents(most)} to move.`
    setErrors(found)
    if (found.from || found.to || found.amount) return false
    void save.run(...moveSteps(db, ledger, [move], today)).then((saved) => {
      if (!saved) return
      setFrom(FREE)
      setTo('')
      setAmount('')
      onSaved?.()
    })
    return true
  }

  const buttons = (
    <>
      <button type="button" className="button text" onClick={() => setAmount(moneyText(most))}>
        All of it
      </button>
      {onCancel && (
        <button type="button" className="button text" onClick={onCancel}>
          Cancel
        </button>
      )}
    </>
  )
  return (
    <Form save={save} submit="Move money" onSubmit={submit} quiet={quiet} actions={buttons}>
      <div className="field-row">
        <SelectField label="From" value={from} onChange={setFrom} error={emptied}>
          <option value={FREE}>No job yet ({formatCents(summary(ledger).noJobYet)})</option>
          {holding.map((j) => (
            <option key={j.id} value={j.id}>
              {j.name} ({formatCents(availableIn(ledger, j.id))})
            </option>
          ))}
          {isEmptied && (
            <option value={from}>
              {nameOf(from) === undefined ? 'A job that was removed' : `${nameOf(from)} (${formatCents(availableIn(ledger, from))})`}
            </option>
          )}
        </SelectField>
        <SelectField label="To" value={to} onChange={setTo} error={errors.to}>
          <option value="">Choose a job</option>
          {(from !== FREE || to === FREE) && <option value={FREE}>No job yet</option>}
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.name}
            </option>
          ))}
          {isGone && <option value={to}>{nameOf(to) ?? 'A job that was removed'}</option>}
        </SelectField>
      </div>
      <TextField label="Amount" type="money" value={amount} onChange={setAmount} error={errors.amount} />
    </Form>
  )
}
