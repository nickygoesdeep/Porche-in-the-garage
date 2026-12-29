import { NO_JOB } from '../../../core/src/activityList.js'
import { jobAvailable } from '../../../core/src/ledger.js'
import { JOB_GROUPS, jobsInOrder } from '../../../core/src/listOrder.js'
import { formatCents } from '../../../core/src/money.js'
import type { Job } from '../../../core/src/types.js'
import { useApp } from '../lib/app.js'
import { SelectField } from './fields.js'

interface Props {
  label: string
  /** A job's id, `NO_JOB`, or empty until they choose. */
  value: string
  onChange: (value: string) => void
  error?: string | undefined
  /** For when the point is to give it a job, so "No job yet" would change nothing. */
  mustChoose?: boolean
  /** A job to list before the others, because it is the likely one. It isn't chosen for them. */
  first?: Job | undefined
  /** New jobs that an AI suggested and nobody has approved yet, by id. */
  waiting?: ReadonlyMap<string, string> | undefined
}

/** Any job, with what it holds, or "No job yet". Nothing is chosen for them. */
export function JobSelect({ label, value: chosen, onChange, error, mustChoose, first, waiting }: Props) {
  const { ledger } = useApp().data
  const jobs = jobsInOrder(ledger.jobs).filter((j) => !j.archived)
  // One that has been deleted can't be kept, so there is nothing chosen.
  const value = chosen === NO_JOB || waiting?.has(chosen) || ledger.jobs.some((j) => j.id === chosen) ? chosen : ''
  const archived = ledger.jobs.find((j) => j.id === value && j.archived)
  return (
    <SelectField label={label} value={value} onChange={onChange} error={error}>
      {value === '' && <option value="">Choose a job</option>}
      {first && (
        <optgroup label="From your rule">
          <option value={first.id}>
            {first.name} ({formatCents(jobAvailable(ledger, first.id))})
          </option>
        </optgroup>
      )}
      {!mustChoose && <option value={NO_JOB}>No job yet</option>}
      {JOB_GROUPS.map(({ name, kinds }) => {
        const those = jobs.filter((j) => j.id !== first?.id && kinds.includes(j.kind))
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
      {waiting && waiting.size > 0 && (
        <optgroup label="Not approved yet">
          {[...waiting].map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </optgroup>
      )}
      {archived && <option value={value}>{archived.name} (archived)</option>}
    </SelectField>
  )
}
