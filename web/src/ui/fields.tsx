import { Fragment, useId, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { Icon, type IconName } from './Icon.js'

const Problem = ({ id, children }: { id: string; children: string | undefined }) =>
  children ? (
    <p id={id} className="problem">
      <Icon name="warning" />
      <span>{children}</span>
    </p>
  ) : null

interface TextFieldProps {
  label: string
  /** Hides the label on screen when what stands in the box says it already. */
  hideLabel?: boolean
  value: string
  onChange: (value: string) => void
  hint?: string
  error?: string | undefined
  /** `money` and `percent` bring up the number pad and show their sign. */
  type?: 'text' | 'money' | 'percent' | 'date'
  /** What the box is for, inside it at the left. */
  icon?: IconName
  placeholder?: string
  /** A button inside the box, at the right. */
  end?: ReactNode
}

export function TextField({ label, hideLabel, value, onChange, hint, error, type = 'text', icon, placeholder, end }: TextFieldProps) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  // Large text puts the button on a line of its own, and what is beside it there belongs to the field too.
  const press = (e: MouseEvent) => {
    if (e.target !== e.currentTarget) return
    e.preventDefault()
    input.current!.focus()
  }
  const described = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ')
  return (
    <div className="field">
      <label htmlFor={id} className={hideLabel ? 'unseen' : undefined}>
        {label}
      </label>
      <div className={type === 'money' || type === 'percent' ? `box ${type}-input` : 'box'} onMouseDown={press}>
        {icon && <Icon name={icon} />}
        <input
          ref={input}
          id={id}
          type={type === 'date' ? 'date' : 'text'}
          inputMode={type === 'money' || type === 'percent' ? 'decimal' : undefined}
          autoComplete="off"
          maxLength={type === 'text' ? 100 : undefined}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={described || undefined}
        />
        {end}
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

/** The chosen words when their box is too narrow for them, or ''. A select's own scrollWidth never tells. */
function cutChoice(select: HTMLSelectElement): string {
  const words = select.selectedOptions[0]?.text ?? ''
  const { fontWeight, fontSize, fontFamily, paddingLeft, paddingRight } = getComputedStyle(select)
  const pen = document.createElement('canvas').getContext('2d')!
  pen.font = `${fontWeight} ${fontSize} ${fontFamily}`
  return pen.measureText(words).width > select.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight) ? words : ''
}

interface SelectFieldProps {
  label: string
  /** Hides the label on screen when the choices say what they are. */
  hideLabel?: boolean
  value: string
  onChange: (value: string) => void
  error?: string | undefined
  children: ReactNode
}

export function SelectField({ label, hideLabel, value, onChange, error, children }: SelectFieldProps) {
  const id = useId()
  const select = useRef<HTMLSelectElement>(null)
  const [cut, setCut] = useState('')
  useLayoutEffect(() => {
    const look = () => setCut(cutChoice(select.current!))
    look()
    const watch = new ResizeObserver(look)
    watch.observe(select.current!)
    // The font can come after the words are drawn, and it is not as wide as the one before it.
    document.fonts.addEventListener('loadingdone', look)
    return () => {
      watch.disconnect()
      document.fonts.removeEventListener('loadingdone', look)
    }
  }, [value, children])
  return (
    <div className="field">
      <label htmlFor={id} className={hideLabel ? 'unseen' : undefined}>
        {label}
      </label>
      <div className="box">
        <select
          ref={select}
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
        >
          {children}
        </select>
        <Icon name="down" />
      </div>
      {/* The select says it already to a screen reader. */}
      {cut && (
        <p className="hint" aria-hidden="true">
          {cut}
        </p>
      )}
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
  /** `under` stands below its choice, such as the fields it asks for. `id` is only for when its place isn't told by `value`. */
  options: { value: T; label: string; hint?: ReactNode; under?: ReactNode; id?: string }[]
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
        <Fragment key={option.id ?? option.value}>
          <label className="choice">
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
          {/* Beside the label, not in it: a press on a field in a label would press the choice too. */}
          {option.under && <div className="under">{option.under}</div>}
        </Fragment>
      ))}
      <Problem id={`${id}-error`}>{error}</Problem>
    </fieldset>
  )
}
