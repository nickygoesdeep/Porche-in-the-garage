import { useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { AppContext } from '../lib/app.js'
import { isFocusLost } from '../lib/focus.js'
import type { Save } from '../lib/useSave.js'
import { Icon } from './Icon.js'

export const SaveError = ({ save }: { save: Save }) =>
  save.error ? (
    <p role="alert" className="warning">
      <Icon name="warning" />
      <span>{save.error}</span>
    </p>
  ) : null

interface FormProps {
  save: Save
  /** The button's words. */
  submit: string
  /** Returns false when something typed needs correcting. Focus then moves to it. */
  onSubmit: () => boolean | void
  quiet?: boolean | undefined
  /** There is nothing to save, or it can't be saved yet. The page says why. */
  disabled?: boolean
  /** Only for a screen that has to work when the money couldn't be loaded. Anywhere else the app says it. */
  readOnly?: boolean
  children: ReactNode
  /** More buttons, beside the main one. */
  actions?: ReactNode
  /** Its buttons are the end of the page, not of a panel. */
  end?: boolean
}

/** A form that keeps what was typed when a save fails. */
export function Form({ save, submit, onSubmit, quiet, disabled, readOnly, children, actions, end }: FormProps) {
  const app = useContext(AppContext)
  const isReadOnly = readOnly ?? app?.readOnly ?? true
  const form = useRef<HTMLFormElement>(null)
  const [refusals, setRefusals] = useState(0)
  useEffect(() => {
    if (refusals > 0) form.current?.querySelector<HTMLElement>('[aria-invalid]')?.focus()
  }, [refusals])

  // Its button can't be pressed while it saves, which leaves focus nowhere. If the form is still here afterwards, so is
  // the person: at what needs correcting, at the button, or at the first thing to change when there is nothing to save.
  const wasBusy = useRef(false)
  useEffect(() => {
    if (save.busy) wasBusy.current = true
    if (save.busy || isReadOnly || !wasBusy.current) return
    wasBusy.current = false
    if (!isFocusLost()) return
    const find = (what: string) => form.current?.querySelector<HTMLElement>(what)
    ;(find('[aria-invalid]') ?? find('.actions button:not([type]):enabled') ?? find('input:checked, select, input'))?.focus()
  }, [save.busy, isReadOnly])

  return (
    <form
      ref={form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (onSubmit() === false) setRefusals((n) => n + 1)
      }}
    >
      {children}
      <SaveError save={save} />
      <div className={end ? 'actions end' : 'actions'}>
        <button className={quiet ? 'button outline' : 'button'} disabled={save.busy || isReadOnly || disabled}>
          {save.busy && !save.error ? 'Saving...' : submit}
        </button>
        {actions}
      </div>
    </form>
  )
}
