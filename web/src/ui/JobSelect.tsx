import { jobAvailable } from '../../../core/src/ledger.js'
import { formatCents } from '../../../core/src/money.js'
import { NO_JOB } from '../lib/activityList.js'
import { useApp } from '../lib/app.js'
import { JOB_GROUPS, jobsInOrder } from '../lib/listOrder.js'
import { SelectField } from './fields.js'

interface Props {
  label: string
  /** A job's id, `NO_JOB`, or empty until they choose. */
  value: string
  onChange: (value: string) => void
  error?: string | undefined
  /** For when the point is to give it a job, so "No job yet" would change nothing. */
  mustChoose?: boolean
}

/** Any job, with what it holds, or "No job yet". Nothing is chosen for them. */
export function JobSelect({ label, value, onChange, error, mustChoose }: Props) {
  const { ledger } = useApp().data
  const jobs = jobsInOrder(ledger.jobs).filter((j) => !j.archived)
  const other = value !== '' && value !== NO_JOB && !jobs.some((j) => j.id === value)
  return (
    <SelectField label={label} value={value} onChange={onChange} error={error}>
      {value === '' && <option value="">Choose a job</option>}
      {!mustChoose && <option value={NO_JOB}>No job yet</option>}
      {JOB_GROUPS.map(({ name, kinds }) => {
        const those = jobs.filter((j) => kinds.includes(j.kind))
        return those.length === 0 ? null : (
          <optgroup key={name} label={name}>
            {those.map((j) => (
              <option key={j.id} value={j.id}>
                {j.name} ({formatCents(jobAvailable(ledger, j.id))})
              </option>
            ))}
          </optgroup>
        )
      })}
      {other && <option value={value}>{ledger.jobs.find((j) => j.id === value)?.name ?? 'A removed job'} (archived)</option>}
    </SelectField>
  )
}
