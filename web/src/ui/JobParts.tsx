import { formatCents } from '../../../core/src/money.js'
import type { Cents } from '../../../core/src/types.js'
import { leftWords, type Part, type TxnErrors } from '../lib/txnFields.js'
import { moneyText, readMoney } from '../lib/typedMoney.js'
import { TextField } from './fields.js'
import { Icon } from './Icon.js'
import { JobSelect } from './JobSelect.js'

interface Props {
  /** The question, while there is only one job. */
  label: string
  parts: Part[]
  onChange: (parts: Part[]) => void
  errors: TxnErrors
  /** What the parts leave over, or null until the whole amount can be read. */
  left: Cents | null
  /** As in `JobSelect`. */
  waiting?: ReadonlyMap<string, string>
}

const centsIn = (part: Part): Cents => {
  const read = readMoney(part.amount)
  return 'cents' in read ? read.cents : 0
}

const fit = (left: Cents): string => (left > 0 ? `Add the ${formatCents(left)} left` : `Take off ${formatCents(-left)}`)

/** The job it is for, or several with a part each. The parts always show what they still leave over. */
export function JobParts({ label, parts, onChange, errors, left, waiting }: Props) {
  const change = (at: number, part: Partial<Part>) => onChange(parts.map((p, i) => (i === at ? { ...p, ...part } : p)))
  if (parts.length === 1) {
    return (
      <div className="field">
        <JobSelect label={label} value={parts[0]!.choice} onChange={(choice) => change(0, { choice })} error={errors.parts?.[0]} waiting={waiting} />
        <button type="button" className="button text" onClick={() => onChange([...parts, { choice: '', amount: '' }])}>
          Split it between jobs
        </button>
      </div>
    )
  }
  const isRight = left === 0
  return (
    <fieldset className="field parts-list" aria-describedby="parts-left">
      <legend>Split between jobs</legend>
      {parts.map((part, i) => (
        <div key={i} className="part">
          <JobSelect label={`Job ${i + 1}`} value={part.choice} onChange={(choice) => change(i, { choice })} error={errors.parts?.[i]} waiting={waiting} />
          <TextField label={`Amount ${i + 1}`} type="money" value={part.amount} onChange={(amount) => change(i, { amount })} error={errors.partAmounts?.[i]} />
          <div className="actions">
            {left !== null && left !== 0 && centsIn(part) + left > 0 && (
              <button type="button" className="button text" aria-label={`${fit(left)}, job ${i + 1}`} onClick={() => change(i, { amount: moneyText(centsIn(part) + left) })}>
                {fit(left)}
              </button>
            )}
            <button type="button" className="button text" aria-label={`Remove job ${i + 1}`} onClick={() => onChange(parts.filter((_, at) => at !== i))}>
              Remove
            </button>
          </div>
        </div>
      ))}
      <p id="parts-left" role="status" className={`words ${isRight ? 'good' : left === null ? 'plain' : 'warning'}`}>
        {left !== null && <Icon name={isRight ? 'check' : 'warning'} />}
        <span>{left === null ? 'Type the whole amount first.' : isRight ? 'It adds up.' : leftWords(left)}</span>
      </p>
      {errors.total && !isRight && (
        <p role="alert" className="problem">
          It can't be saved until the parts add up.
        </p>
      )}
      <button type="button" className="button text" onClick={() => onChange([...parts, { choice: '', amount: '' }])}>
        Add another job
      </button>
    </fieldset>
  )
}
