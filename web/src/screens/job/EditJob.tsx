import { useState } from 'react'
import { billStatus } from '../../../../core/src/shortfall.js'
import type { Job } from '../../../../core/src/types.js'
import { updateAccount } from '../../../../data/accounts.js'
import { updateJob } from '../../../../data/writes.js'
import { useApp } from '../../lib/app.js'
import { changesTo, fieldsOfJob, type JobErrors, type JobFields } from '../../lib/jobFields.js'
import { useSave } from '../../lib/useSave.js'
import type { Step } from '../../lib/useWriter.js'
import { TextField } from '../../ui/fields.js'
import { Form } from '../../ui/Form.js'
import { JobFormFields } from '../../ui/JobFormFields.js'

/** Changes a job's name, amount and dates, and a debt's interest rate. What it is for stays as it was. */
export function EditJob({ job, onDone, onCancel }: { job: Job; onDone: () => void; onCancel: () => void }) {
  const { db, data, today } = useApp()
  const save = useSave()
  // What they left alone shows the job as it is now, also after a save is refused because it had changed.
  const now = fieldsOfJob(job, data.ledger)
  const [typed, setTyped] = useState<Partial<JobFields>>({})
  const fields = { ...now, ...typed }
  const [errors, setErrors] = useState<JobErrors>({})
  const change = (part: Partial<JobFields>) => setTyped((before) => ({ ...before, ...part }))

  function submit(): boolean {
    const found = changesTo(now, fields)
    setErrors('errors' in found ? found.errors : {})
    if ('errors' in found) return false
    const { patch, apr } = found
    const { accountId } = job
    const { nextDue } = billStatus(job, data.ledger)
    const steps: Step[] = []
    if (Object.keys(patch).length > 0) steps.push({ set: () => updateJob(db, job.id, patch, { today, nextDue }) })
    if (apr !== undefined && accountId !== null) steps.push({ set: () => updateAccount(db, accountId, { apr }) })
    if (steps.length === 0) onCancel()
    else void save.run(...steps).then((saved) => saved && onDone())
    return true
  }

  return (
    <Form
      save={save}
      submit="Save"
      onSubmit={submit}
      actions={
        <button type="button" className="button text" onClick={onCancel}>
          Cancel
        </button>
      }
    >
      <TextField label="Name" value={fields.name} onChange={(name) => change({ name })} error={errors.name} />
      <JobFormFields fields={fields} errors={errors} onChange={change} />
    </Form>
  )
}
