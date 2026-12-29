import { useMemo, useState } from 'react'
import { workOut } from '../../../../core/src/aiSuggestions.js'
import { useApp } from '../../lib/app.js'
import { changed, type Around, type Part } from '../../lib/suggestionGroups.js'
import { fieldsFor, GONE, ledgerFor, readFields, type PartErrors, type PartFields } from '../../lib/suggestionFields.js'
import { changeWords, inLine } from '../../lib/suggestionWords.js'
import { CheckField } from '../../ui/fields.js'
import { Form } from '../../ui/Form.js'
import { Problem } from '../../ui/Problem.js'
import { EditPart } from './EditPart.js'

interface Props {
  parts: Part[]
  suggestionId: string
  ctx: Around
  onDone: (parts: Part[]) => void
  onCancel: () => void
}

/** Nothing here is saved: the card works out what is chosen, and approving it is the next step. */
const NO_SAVE = { busy: false, error: null, run: async () => true }

/** Changes a suggestion before it is approved, one part at a time, or leaves parts out. */
export function EditSuggestion({ parts, suggestionId, ctx, onDone, onCancel }: Props) {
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
    const worked = workOut(changes, ledger, { ...ctx, suggestionId })
    return changeWords(changes, worked, ledger, ctx.today, ctx.newJobs)
  }, [parts, ledger, suggestionId, ctx])

  /** The ledger that a part is changed on. It goes by the parts as they came in here, so that what was typed keeps its meaning. */
  const on = (at: number) => {
    const kept = parts.filter((p, i) => !p.out || i === at).map((p) => p.change)
    return ledgerFor(parts[at]!.change, kept, ledger, { ...ctx, suggestionId })
  }
  /** The new job that has to be approved before this can be changed, if that is all that is in the way. */
  const waitsFor = ({ change }: Part) => (change.type === 'change_job' ? ctx.waitingJobs.get(change.jobId) : undefined)
  /** A part that was never opened stays as it came. */
  const read = (at: number): ReturnType<typeof readFields> => {
    const { change } = parts[at]!
    const fields = typed.get(at) ?? (at === open ? fieldsFor(change, on(at), today) : null)
    if (fields) return readFields(change, fields, on(at), today, ctx.waitingJobs)
    return at === open && !waitsFor(parts[at]!) ? { errors: { gone: GONE } } : { change }
  }
  /** Leaves the one that is open, unless something in it needs correcting. */
  function goTo(next: number | null): boolean {
    const found = open === null || out.has(open) ? null : read(open)
    const wrong = found && 'errors' in found && !found.errors.gone ? found.errors : null
    setErrors(wrong ?? {})
    if (wrong) return false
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
    // One that was closed can need correcting too, when a job went since.
    const wrong = [open, ...typed.keys()].find((at) => at !== null && !out.has(at) && 'errors' in read(at))
    if (wrong !== undefined && wrong !== null) {
      const found = read(wrong)
      setOpen(wrong)
      setErrors('errors' in found ? found.errors : {})
      return false
    }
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
          const { title, facts, quote } = words[at]!
          const isOpen = open === at
          const start = isOpen ? fieldsFor(part.change, on(at), today) : null
          const first = waitsFor(part)
          // What was typed is no use once what it is about has gone.
          const fields = start && (typed.get(at) ?? start)
          return (
            <li key={at}>
              {!isOne && (
                <>
                  <h4>{title}</h4>
                  {!isOpen && facts.length > 0 && <p className="hint">{inLine(facts)}</p>}
                  {!isOpen && quote && <p className="says">“{quote}”</p>}
                  <CheckField label="Leave this out" name={`Leave this out: ${title}`} checked={out.has(at)} onChange={(isOut) => leaveOut(at, isOut)} />
                </>
              )}
              {isOpen && fields && (
                <EditPart
                  change={part.change}
                  fields={fields}
                  errors={errors}
                  waitingJobs={ctx.waitingJobs}
                  onChange={(now) => setTyped((all) => new Map([...all, [at, now]]))}
                />
              )}
              {isOpen && !fields && (
                <p role="status">
                  {first
                    ? `The new job "${first}" has to be approved first. Then you can change this.`
                    : `${GONE} ${isOne ? 'Cancel, then decline it.' : 'You can only leave it out.'}`}
                </p>
              )}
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
