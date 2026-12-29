import { useMemo, useState } from 'react'
import { workOut } from '../../../../core/src/aiSuggestions.js'
import { useApp } from '../../lib/app.js'
import { changed, type Around, type Part } from '../../lib/suggestionGroups.js'
import { GONE, NO_CHANGE, readAll, typedOver, type PartErrors, type Typed } from '../../lib/suggestionFields.js'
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
  const { ledger } = useApp().data
  const isOne = parts.length === 1
  const [out, setOut] = useState<ReadonlySet<number>>(() => new Set(parts.flatMap((p, i) => (p.out ? [i] : []))))
  const [open, setOpen] = useState<number | null>(isOne ? 0 : null)
  const [typed, setTyped] = useState<ReadonlyMap<number, Typed>>(new Map())
  const [errors, setErrors] = useState<PartErrors>({})
  const [isEmpty, setIsEmpty] = useState(false)
  const words = useMemo(() => {
    const changes = parts.map((p) => p.change)
    const worked = workOut(changes, ledger, { ...ctx, suggestionId })
    return changeWords(changes, worked, ledger, ctx.today, ctx.newJobs)
  }, [parts, ledger, suggestionId, ctx])

  const readings = useMemo(
    () => readAll(parts.map(({ change }, at) => ({ change, out: out.has(at), typed: typed.get(at) ?? {} })), open, ledger, { ...ctx, suggestionId }),
    [parts, out, typed, open, ledger, ctx, suggestionId],
  )
  /** Leaves the one that is open, unless something in it needs correcting. What changes nothing now can still do so once another part is changed. */
  function goTo(next: number | null): boolean {
    const found = open === null || out.has(open) ? null : readings[open]!.read
    const wrong = found && 'errors' in found && !found.errors.gone && found.errors.name !== NO_CHANGE ? found.errors : null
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
    const wrong = [open, ...typed.keys()].find((at) => at !== null && !out.has(at) && 'errors' in readings[at]!.read)
    if (wrong !== undefined && wrong !== null) {
      const found = readings[wrong]!.read
      setOpen(wrong)
      setErrors('errors' in found ? found.errors : {})
      return false
    }
    onDone(
      parts.map((part, at) => {
        const found = out.has(at) ? part : readings[at]!.read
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
          const { fields, missing } = readings[at]!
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
                  onChange={(now) => setTyped((all) => new Map([...all, [at, typedOver(all.get(at) ?? {}, fields, now)]]))}
                />
              )}
              {isOpen && missing && (
                <p role="status">
                  {missing}
                  {missing === GONE && (isOne ? ' Cancel, then decline it.' : ' You can only leave it out.')}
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
