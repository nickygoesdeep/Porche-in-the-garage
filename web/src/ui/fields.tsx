import { useId, type ReactNode } from 'react'

const Problem = ({ id, children }: { id: string; children: string | undefined }) =>
  children ? (
    <p id={id} className="problem">
      {children}
    </p>
  ) : null

interface TextFieldProps {
  label: string
  value: string
  onChange: (value: string) => void
  hint?: string
  error?: string | undefined
  /** `money` and `percent` bring up the number pad and show their sign. */
  type?: 'text' | 'money' | 'percent' | 'date'
}

export function TextField({ label, value, onChange, hint, error, type = 'text' }: TextFieldProps) {
  const id = useId()
  const described = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ')
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className={type === 'money' || type === 'percent' ? `${type}-input` : undefined}>
        <input
          id={id}
          type={type === 'date' ? 'date' : 'text'}
          inputMode={type === 'money' || type === 'percent' ? 'decimal' : undefined}
          autoComplete="off"
          maxLength={type === 'text' ? 100 : undefined}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={described || undefined}
        />
      </div>
      {hint && (
        <p id={`${id}-hint`} className="hint">
          {hint}
        </p>
      )}
      <Problem id={`${id}-error`}>{error}</Problem>
    </div>
  )
}

interface SelectFieldProps {
  label: string
  value: string
  onChange: (value: string) => void
  error?: string | undefined
  children: ReactNode
}

export function SelectField({ label, value, onChange, error, children }: SelectFieldProps) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      >
        {children}
      </select>
      <Problem id={`${id}-error`}>{error}</Problem>
    </div>
  )
}

interface CheckFieldProps {
  label: string
  /** Said instead of the label, where several on the page would sound the same. */
  name?: string
  checked: boolean
  onChange: (on: boolean) => void
}

export function CheckField({ label, name, checked, onChange }: CheckFieldProps) {
  return (
    <label className="choice">
      <input type="checkbox" aria-label={name} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  )
}

interface RadioFieldProps<T extends string> {
  legend: string
  /** Hides the legend on screen when the page title already asks the question. */
  hideLegend?: boolean
  options: { value: T; label: string; hint?: ReactNode }[]
  value: T | null
  onChange: (value: T) => void
  error?: string | undefined
}

export function RadioField<T extends string>({ legend, hideLegend, options, value, onChange, error }: RadioFieldProps<T>) {
  const id = useId()
  return (
    <fieldset className="field" aria-describedby={error ? `${id}-error` : undefined}>
      <legend className={hideLegend ? 'unseen' : undefined}>{legend}</legend>
      {options.map((option, i) => (
        <label key={option.value} className="choice">
          <input
            type="radio"
            name={id}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
            aria-invalid={error && i === 0 ? true : undefined}
            aria-describedby={option.hint ? `${id}-${option.value}` : undefined}
          />
          <span>
            {option.label}
            {option.hint && (
              <small id={`${id}-${option.value}`} className="hint">
                {option.hint}
              </small>
            )}
          </span>
        </label>
      ))}
      <Problem id={`${id}-error`}>{error}</Problem>
    </fieldset>
  )
}
