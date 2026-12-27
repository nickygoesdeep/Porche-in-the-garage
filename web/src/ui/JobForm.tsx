import { useRef, useState } from 'react'
import type { Job } from '../../../core/src/types.js'
import { useApp } from '../lib/app.js'
import { addJobSteps } from '../lib/addJobSteps.js'
import { aprOf, emptyJobFields, readJobFields, type JobErrors, type JobFields } from '../lib/jobFields.js'
import { rateText } from '../lib/rate.js'
import { starterJobs } from '../lib/starterJobs.js'
import { useSave } from '../lib/useSave.js'
import { useTypedNotice } from '../lib/useTypedNotice.js'
import { SelectField, TextField } from './fields.js'
import { Form } from './Form.js'
import { JobFormFields } from './JobFormFields.js'

interface Props {
  onClose: () => void
  /** What the form holds to begin with, for a screen that keeps what is typed, and is told of each change. */
  start?: JobFields
  onFields?: (fields: JobFields) => void
  /** Runs before that once a job is saved, with its name. */
  onAdded?: (name: string) => void
  /** Told whether the form holds anything not saved yet. */
  onTyped?: (typed: boolean) => void
}

/** Adds one job of any kind. A debt job is for a card or loan that doesn't have one. */
export function JobForm({ onClose, start: kept, onFields, onAdded, onTyped }: Props) {
  const { db, data } = useApp()
  const { ledger } = data
  const save = useSave()
  const [fields, setFields] = useState(() => kept ?? emptyJobFields())
  const latest = useRef(fields)
  const [errors, setErrors] = useState<JobErrors>({})
  const change = (part: Partial<JobFields>) => {
    // Two parts can change at once, so each starts from the last.
    latest.current = { ...latest.current, ...part }
    setFields(latest.current)
    onFields?.(latest.current)
  }
  const debts = starterJobs(ledger).filter((s) => s.kind === 'debt')
  // Choosing a kind alone loses nothing worth asking about.
  const start = emptyJobFields()
  useTypedNotice(JSON.stringify({ ...fields, kind: start.kind }) !== JSON.stringify(start), onTyped)

  /** Fills in the debt's own name and rate, unless they have typed a name themselves. */
  function chooseDebt(accountId: string | null) {
    const isOwnName = fields.name !== '' && !debts.some((d) => d.name === fields.name)
    const name = debts.find((d) => d.accountId === accountId)?.name ?? ''
    change({ accountId, rate: rateText(aprOf(ledger, accountId)), ...(!isOwnName && { name }) })
  }

  function chooseKind(kind: Job['kind']) {
    if (kind === 'debt' || fields.kind === 'debt') chooseDebt(kind === 'debt' ? debts[0]!.accountId : null)
    change({ kind })
  }

  function submit(): boolean {
    const read = readJobFields(fields)
    // Another device may have given this debt a job, or cleared it, since the form was opened.
    const isGone = fields.kind === 'debt' && !debts.some((d) => d.accountId === fields.accountId)
    const found: JobErrors = { ...('errors' in read && read.errors), ...(isGone && { accountId: 'Choose which debt it is.' }) }
    setErrors(found)
    if ('errors' in read || isGone) return false
    void save.run(...addJobSteps(db, ledger, read)).then((saved) => {
      if (!saved) return
      onAdded?.(read.value.name)
      onClose()
    })
    return true
  }

  return (
    <Form
      save={save}
      submit="Add job"
      onSubmit={submit}
      actions={
        <button type="button" className="button text" onClick={onClose}>
          Cancel
        </button>
      }
    >
      <TextField label="Name" value={fields.name} onChange={(name) => change({ name })} error={errors.name} />
      <SelectField label="What is it for?" value={fields.kind} onChange={(kind) => chooseKind(kind as Job['kind'])}>
        <option value="spending">Everyday spending</option>
        <option value="bill">A bill</option>
        <option value="goal">Saving for something</option>
        {(debts.length > 0 || fields.kind === 'debt') && <option value="debt">Paying off a debt</option>}
      </SelectField>
      {fields.kind === 'debt' && (
        <SelectField label="Which debt?" value={fields.accountId ?? ''} onChange={chooseDebt} error={errors.accountId}>
          {debts.map((d) => (
            <option key={d.slug} value={d.accountId!}>
              {ledger.accounts.find((a) => a.id === d.accountId)?.name}
            </option>
          ))}
          {!debts.some((d) => d.accountId === fields.accountId) && <option value={fields.accountId ?? ''}>Choose one</option>}
        </SelectField>
      )}
      <JobFormFields fields={fields} errors={errors} onChange={change} />
    </Form>
  )
}
