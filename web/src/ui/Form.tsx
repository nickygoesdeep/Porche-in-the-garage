import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useApp } from '../lib/app.js'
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
  /** The button's words. After a save that got no answer it says "Try again". */
  submit: string
  /** Returns false when something typed needs correcting. Focus then moves to it. */
  onSubmit: () => boolean | void
  quiet?: boolean | undefined
  children: ReactNode
  /** More buttons, beside the main one. */
  actions?: ReactNode
}

/** A form that keeps what was typed when a save fails. */
export function Form({ save, submit, onSubmit, quiet, children, actions }: FormProps) {
  const { readOnly } = useApp()
  const form = useRef<HTMLFormElement>(null)
  const [refusals, setRefusals] = useState(0)
  useEffect(() => {
    if (refusals > 0) form.current?.querySelector<HTMLElement>('[aria-invalid]')?.focus()
  }, [refusals])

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
      <div className="actions">
        <button className={quiet ? 'button outline' : 'button'} disabled={save.busy || readOnly}>
          {save.busy ? 'Saving...' : save.canRetry ? 'Try again' : submit}
        </button>
        {actions}
      </div>
    </form>
  )
}
