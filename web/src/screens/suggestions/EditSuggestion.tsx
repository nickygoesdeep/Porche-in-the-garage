import { useMemo, useState } from 'react'
import { workOut } from '../../../../core/src/aiSuggestions.js'
import { useApp } from '../../lib/app.js'
import { changed, type Part } from '../../lib/suggestionGroups.js'
import { fieldsFor, readFields, type PartErrors, type PartFields } from '../../lib/suggestionFields.js'
import { suggestionWords } from '../../lib/suggestionWords.js'
import { CheckField } from '../../ui/fields.js'
import { Form } from '../../ui/Form.js'
import { Problem } from '../../ui/Problem.js'
import { EditPart } from './EditPart.js'

interface Props {
  parts: Part[]
  suggestionId: string
  waitingJobs: ReadonlyMap<string, string>
  onDone: (parts: Part[]) => void
  onCancel: () => void
}

/** Nothing here is saved: the card works out what is chosen, and approving it is the next step. */
const NO_SAVE = { busy: false, error: null, run: async () => true }

/** Changes a suggestion before it is approved, one part at a time, or leaves parts out. */
export function EditSuggestion({ parts, suggestionId, waitingJobs, onDone, onCancel }: Props) {
  const { data, today } = useApp()
  const { ledger } = data
  const isOne = parts.length === 1
  const [out, setOut] = useState<ReadonlySet<number>>(() => new Set(parts.flatMap((p, i) => (p.out ? [i] : []))))
  const [open, setOpen] = useState<number | null>(isOne ? 0 : null)
  const [typed, setTyped] = useState<ReadonlyMap<number, PartFields>>(new Map())
  const [errors, setErrors] = useState<PartErrors>({})
  const [isEmpty, setIsEmpty] = useState(false)
  const words = useMemo(() => {
    const changes = parts.map((p) => p.change)
    const worked = workOut(changes, ledger, { today, suggestionId, hasOpenPromise: false, waitingJobs: new Map(waitingJobs) })
    return suggestionWords(changes, worked, ledger, today)
  }, [parts, ledger, today, suggestionId, waitingJobs])

  const read = (at: number) => {
    const fields = typed.get(at)
    return fields ? readFields(parts[at]!.change, fields, ledger, today) : { change: parts[at]!.change }
  }
  /** Leaves the one that is open, unless something in it needs correcting. */
  function goTo(next: number | null): boolean {
    const found = open === null || out.has(open) ? null : read(open)
    setErrors(found && 'errors' in found ? found.errors : {})
    if (found && 'errors' in found) return false
    setOpen(next)
    return true
  }
  function leaveOut(at: number, isOut: boolean) {
    setIsEmpty(false)
    setOut((now) => new Set(isOut ? [...now, at] : [...now].filter((i) => i !== at)))
    if (isOut && open === at) {
      setErrors({})
      setOpen(null)
    }
  }
  function submit(): boolean {
    if (out.size === parts.length) {
      setIsEmpty(true)
      return false
    }
    if (!goTo(open)) return false
    onDone(
      parts.map((part, at) => {
        const found = out.has(at) ? part : read(at)
        return { ...('change' in found ? changed(part, found.change) : part), out: out.has(at) }
      }),
    )
    return true
  }

  return (
    <Form
      save={NO_SAVE}
      submit="Use these changes"
      onSubmit={submit}
      actions={
        <button type="button" className="button text" onClick={onCancel}>
          Cancel
        </button>
      }
    >
      <ul className="edit-parts">
        {parts.map((part, at) => {
          const { title, facts } = words[at]!
          const isOpen = open === at
          const fields = typed.get(at) ?? (isOpen ? fieldsFor(part.change, ledger, today) : null)
          return (
            <li key={at}>
              {!isOne && (
                <>
                  <h4>{title}</h4>
                  {!isOpen && facts.length > 0 && <p className="hint">{facts.map((f) => `${f.label}: ${f.after}`).join(' · ')}</p>}
                  <CheckField label="Leave this out" name={`Leave this out: ${title}`} checked={out.has(at)} onChange={(isOut) => leaveOut(at, isOut)} />
                </>
              )}
              {isOpen && fields && (
                <EditPart
                  change={part.change}
                  fields={fields}
                  errors={errors}
                  waitingJobs={waitingJobs}
                  onChange={(now) => setTyped((all) => new Map([...all, [at, now]]))}
                />
              )}
              {isOpen && !fields && <p className="hint">What this is about has gone, so there is nothing to change. You can only leave it out.</p>}
              {!isOne && !out.has(at) && (
                <button type="button" className="button text start-line" aria-expanded={isOpen} aria-label={`${isOpen ? 'Close' : 'Change'} ${title}`} onClick={() => goTo(isOpen ? null : at)}>
                  {isOpen ? 'Close' : typed.has(at) ? 'Change again' : 'Change'}
                </button>
              )}
            </li>
          )
        })}
      </ul>
      {isEmpty && <Problem>Nothing is left to approve. Keep one, or cancel and decline it.</Problem>}
      <p className="hint">Nothing is saved until you approve it.</p>
    </Form>
  )
}
