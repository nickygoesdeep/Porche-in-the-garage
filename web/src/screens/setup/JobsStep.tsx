import { useState } from 'react'
import { formatDay } from '../../../../core/src/dates.js'
import { JOB_GROUPS, jobsInOrder } from '../../../../core/src/listOrder.js'
import { formatCents } from '../../../../core/src/money.js'
import type { Job } from '../../../../core/src/types.js'
import { removeJob } from '../../../../data/jobs.js'
import { addJobSteps } from '../../lib/addJobSteps.js'
import { useApp } from '../../lib/app.js'
import { aprOf, emptyJobFields, readJobFields, type JobErrors, type JobFields } from '../../lib/jobFields.js'
import { rateText } from '../../lib/rate.js'
import { starterJobs, type StarterJob } from '../../lib/starterJobs.js'
import { useIsHere } from '../../lib/useIsHere.js'
import { useSaid } from '../../lib/useSaid.js'
import { useSave } from '../../lib/useSave.js'
import type { Step } from '../../lib/useWriter.js'
import { CheckField } from '../../ui/fields.js'
import { Form, SaveError } from '../../ui/Form.js'
import { Icon } from '../../ui/Icon.js'
import { JobForm } from '../../ui/JobForm.js'
import { JobFormFields } from '../../ui/JobFormFields.js'
import { KindDot } from '../../ui/KindDot.js'
import { Notices } from '../../ui/Notices.js'
import { Said } from '../../ui/Said.js'
import { Title } from '../../ui/Title.js'
import type { StepProps } from '../Setup.js'

export function JobsStep({ onNext, onBack, draft: { picked, own }, onDraft }: StepProps) {
  const { db, data, readOnly } = useApp()
  const jobs = jobsInOrder(data.ledger.jobs)
  const save = useSave()
  const isHere = useIsHere()
  const { said, say } = useSaid()
  const [errors, setErrors] = useState<Record<string, JobErrors>>({})
  /** Their own job has something typed that isn't added yet, and whether they were told. */
  const [ownTyped, setOwnTyped] = useState(false)
  const [asked, setAsked] = useState(false)
  const isAsking = asked && ownTyped
  const starters = starterJobs(data.ledger)

  const change = (slug: string, part: Partial<JobFields>) =>
    onDraft({ picked: { ...picked, [slug]: { ...picked[slug]!, ...part } } })
  function toggle({ slug, name, kind, accountId }: StarterJob, on: boolean) {
    const { [slug]: _, ...rest } = picked
    const fresh = () => emptyJobFields({ name, kind, accountId, rate: rateText(aprOf(data.ledger, accountId)) })
    onDraft({ picked: on ? { ...rest, [slug]: fresh() } : rest })
  }

  function submit(): boolean {
    if (!ownTyped) return addPicked()
    setAsked(true)
    return true
  }

  function addPicked(): boolean {
    const wanted: Step[] = []
    const found: Record<string, JobErrors> = {}
    for (const { slug } of starters.filter((s) => picked[s.slug])) {
      const read = readJobFields(picked[slug]!)
      if ('errors' in read) found[slug] = read.errors
      else wanted.push(...addJobSteps(db, data.ledger, read))
    }
    setErrors(found)
    if (Object.keys(found).length > 0) return false
    if (wanted.length === 0) {
      onNext()
      return true
    }
    // Any that were saved are no longer offered, so carrying on after a failure adds only the rest.
    void save.run(...wanted).then((saved) => {
      if (!saved) return
      // They may have gone back meanwhile, or come back again and picked more.
      onDraft((now) => ({ picked: Object.fromEntries(Object.entries(now.picked).filter(([slug]) => !picked[slug])) }))
      if (isHere()) onNext()
    })
    return true
  }

  return (
    <>
      <Title>Pick some jobs</Title>
      <p className="lead">A job is what a bit of your money is for. Pick a few to start. You can add more any time.</p>
      <Notices />
      <Said said={said} />
      <div className="card">
        {jobs.length > 0 && (
          <ul className="rows stacked">
            {jobs.map((job) => (
              <JobRow key={job.id} job={job} onRemoved={() => say(`${job.name} is removed.`)} />
            ))}
          </ul>
        )}
        {/* Always the second child, so that a job arriving from elsewhere never takes away what is typed. */}
        {own ? (
          <section aria-label="Your own job">
            <JobForm
              start={own}
              onFields={(fields) => onDraft({ own: fields })}
              onClose={() => onDraft({ own: null })}
              onAdded={(name) => say(`${name} is added.`)}
              onTyped={(isTyped) => {
                setAsked(false)
                setOwnTyped(isTyped)
              }}
            />
          </section>
        ) : (
          <button className="button outline" onClick={() => onDraft({ own: emptyJobFields() })}>
            Add your own
          </button>
        )}
      </div>
      <Form
        save={save}
        submit="Continue"
        end
        quiet={own !== null}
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
        {JOB_GROUPS.map(({ name, kinds }, i) => {
          const offered = starters.filter((s) => kinds.includes(s.kind))
          if (offered.length === 0) return null
          const id = `starters-${i}`
          return (
            <section key={name} className="card" aria-labelledby={id}>
              <h2 id={id}>
                <KindDot kind={kinds[0]!} /> {name}
              </h2>
              <ul className="rows stacked">
                {offered.map((s) => (
                  <li key={s.slug}>
                    <CheckField label={s.name} checked={!!picked[s.slug]} onChange={(on) => toggle(s, on)} />
                    {picked[s.slug] && (
                      <fieldset className="under">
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

function JobRow({ job, onRemoved }: { job: Job; onRemoved: () => void }) {
  const { db, today, readOnly } = useApp()
  const save = useSave()
  return (
    <li>
      <div className="job-row">
        <div>
          <h3>{job.name}</h3>
          <p className="hint">{describe(job, today)}</p>
        </div>
        <button
          className="button text"
          aria-label={`Remove ${job.name}`}
          disabled={readOnly || save.busy}
          onClick={() => void save.run({ set: () => removeJob(db, job.id) }).then((saved) => saved && onRemoved())}
        >
          Remove
        </button>
      </div>
      <SaveError save={save} />
    </li>
  )
}
