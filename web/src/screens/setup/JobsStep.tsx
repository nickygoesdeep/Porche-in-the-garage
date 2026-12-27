import { useState } from 'react'
import { formatDay } from '../../../../core/src/dates.js'
import { formatCents } from '../../../../core/src/money.js'
import type { Job } from '../../../../core/src/types.js'
import { addJob, removeJob, type NewJob } from '../../../../data/jobs.js'
import { useApp } from '../../lib/app.js'
import { emptyJobFields, readJobFields, type JobErrors, type JobFields } from '../../lib/jobFields.js'
import { jobsInOrder } from '../../lib/listOrder.js'
import { starterJobs, type StarterJob } from '../../lib/starterJobs.js'
import { useSave } from '../../lib/useSave.js'
import { useTypedNotice } from '../../lib/useTypedNotice.js'
import { CheckField, SelectField, TextField } from '../../ui/fields.js'
import { Form, SaveError } from '../../ui/Form.js'
import { Icon } from '../../ui/Icon.js'
import { JobFormFields } from '../../ui/JobFormFields.js'
import { Title } from '../../ui/Title.js'
import type { StepProps } from '../Setup.js'

const GROUPS: { name: string; kinds: Job['kind'][] }[] = [
  { name: 'Bills', kinds: ['bill'] },
  { name: 'Spending', kinds: ['spending'] },
  { name: 'Goals and debt', kinds: ['goal', 'debt'] },
]

export function JobsStep({ onNext, onBack }: StepProps) {
  const { db, data, readOnly } = useApp()
  const jobs = jobsInOrder(data.ledger.jobs)
  const save = useSave()
  const [picked, setPicked] = useState<Record<string, JobFields>>({})
  const [errors, setErrors] = useState<Record<string, JobErrors>>({})
  const [addingOwn, setAddingOwn] = useState(false)
  /** Their own job has something typed that isn't added yet, and whether they were told. */
  const [ownTyped, setOwnTyped] = useState(false)
  const [asked, setAsked] = useState(false)
  const isAsking = asked && ownTyped
  const starters = starterJobs(data.ledger)

  const change = (slug: string, part: Partial<JobFields>) =>
    setPicked((now) => ({ ...now, [slug]: { ...now[slug]!, ...part } }))
  function toggle({ slug, name, kind, accountId }: StarterJob, on: boolean) {
    setPicked(({ [slug]: _, ...rest }) => (on ? { ...rest, [slug]: emptyJobFields({ name, kind, accountId }) } : rest))
  }

  function submit(): boolean {
    if (!ownTyped) return addPicked()
    setAsked(true)
    return true
  }

  function addPicked(): boolean {
    const wanted: NewJob[] = []
    const found: Record<string, JobErrors> = {}
    for (const { slug } of starters.filter((s) => picked[s.slug])) {
      const read = readJobFields(picked[slug]!)
      if ('errors' in read) found[slug] = read.errors
      else wanted.push(read.value)
    }
    setErrors(found)
    if (Object.keys(found).length > 0) return false
    if (wanted.length === 0) {
      onNext()
      return true
    }
    // Any that were saved are no longer offered, so carrying on after a failure adds only the rest.
    void save.run(...wanted.map((job) => (key: string) => addJob(db, job, key))).then((saved) => {
      if (saved) onNext()
    })
    return true
  }

  return (
    <>
      <Title>Pick some jobs</Title>
      <p className="lead">A job is what a bit of your money is for. Pick a few to start. You can add more any time.</p>
      {jobs.length > 0 && (
        <ul className="cards">
          {jobs.map((job) => (
            <JobRow key={job.id} job={job} />
          ))}
        </ul>
      )}
      {addingOwn ? (
        <section className="card" aria-label="Your own job">
          <OwnJobForm
            onClose={() => setAddingOwn(false)}
            onTyped={(isTyped) => {
              setAsked(false)
              setOwnTyped(isTyped)
            }}
          />
        </section>
      ) : (
        <button className="button outline" onClick={() => setAddingOwn(true)}>
          Add your own
        </button>
      )}
      <Form
        save={save}
        submit="Continue"
        onSubmit={submit}
        actions={
          <>
            {isAsking && (
              <button type="button" className="button text" disabled={readOnly} onClick={addPicked}>
                Continue without it
              </button>
            )}
            <button type="button" className="button text" onClick={onBack}>
              Back
            </button>
          </>
        }
      >
        {GROUPS.map(({ name, kinds }) => {
          const offered = starters.filter((s) => kinds.includes(s.kind))
          if (offered.length === 0) return null
          return (
            <section key={name} className="starters">
              <h2>{name}</h2>
              <ul className="cards">
                {offered.map((s) => (
                  <li key={s.slug} className="card">
                    <CheckField label={s.name} checked={!!picked[s.slug]} onChange={(on) => toggle(s, on)} />
                    {picked[s.slug] && (
                      <fieldset className="picked">
                        <legend className="unseen">{s.name}</legend>
                        <JobFormFields
                          fields={picked[s.slug]!}
                          errors={errors[s.slug] ?? {}}
                          onChange={(part) => change(s.slug, part)}
                        />
                      </fieldset>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
        {isAsking && (
          <p role="alert" className="warning">
            <Icon name="warning" />
            <span>There's a job still in the form. Add it first, or continue without it.</span>
          </p>
        )}
      </Form>
    </>
  )
}

function describe(job: Job, today: string): string {
  const amount = job.target === null ? null : formatCents(job.target)
  if (job.kind === 'spending') return amount ? `${amount} a month` : 'Spending'
  const due = job.dueDate && formatDay(job.dueDate, today)
  if (job.kind === 'bill') return [amount ?? 'Bill', due && `due ${due}`].filter(Boolean).join(', ')
  return [job.kind === 'goal' ? `Goal${amount ? ` of ${amount}` : ''}` : 'Paying off debt', due && `by ${due}`].filter(Boolean).join(', ')
}

function JobRow({ job }: { job: Job }) {
  const { db, today, readOnly } = useApp()
  const save = useSave()
  return (
    <li className="card">
      <div className="job-row">
        <div>
          <h3>{job.name}</h3>
          <p className="hint">{describe(job, today)}</p>
        </div>
        <button
          className="button text"
          aria-label={`Remove ${job.name}`}
          disabled={readOnly || save.busy}
          onClick={() => void save.run({ set: () => removeJob(db, job.id) })}
        >
          Remove
        </button>
      </div>
      <SaveError save={save} />
    </li>
  )
}

function OwnJobForm({ onClose, onTyped }: { onClose: () => void; onTyped: (typed: boolean) => void }) {
  const { db } = useApp()
  const save = useSave()
  const [fields, setFields] = useState(emptyJobFields)
  const [errors, setErrors] = useState<JobErrors>({})
  const change = (part: Partial<JobFields>) => setFields((now) => ({ ...now, ...part }))
  // Choosing a kind alone loses nothing worth asking about.
  const start = emptyJobFields()
  useTypedNotice(JSON.stringify({ ...fields, kind: start.kind }) !== JSON.stringify(start), onTyped)

  function submit(): boolean {
    const read = readJobFields(fields)
    setErrors('errors' in read ? read.errors : {})
    if ('errors' in read) return false
    void save.run((key) => addJob(db, read.value, key)).then((saved) => {
      if (saved) onClose()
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
      <SelectField label="What is it for?" value={fields.kind} onChange={(kind) => change({ kind: kind as Job['kind'] })}>
        <option value="spending">Everyday spending</option>
        <option value="bill">A bill</option>
        <option value="goal">Saving for something</option>
      </SelectField>
      <JobFormFields fields={fields} errors={errors} onChange={change} />
    </Form>
  )
}
