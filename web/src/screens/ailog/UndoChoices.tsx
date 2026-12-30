import { useMemo, useRef, useState, type ReactNode } from 'react'
import type { Choice } from '../../../../data/undo.js'
import { useApp } from '../../lib/app.js'
import { useFocusNext } from '../../lib/focus.js'
import { count } from '../../lib/signed.js'
import { AGAIN, askedWords, choiceWords, type Asked } from '../../lib/undoWords.js'
import type { Question } from '../../lib/useUndo.js'
import { RadioField } from '../../ui/fields.js'
import { Panel } from '../../ui/Panel.js'
import { Problem } from '../../ui/Problem.js'

interface Props {
  question: Question
  /** What they chose before, which stands for whatever is still the same. */
  chosen: Choice[]
  /** Which one it is about, where that isn't plain. */
  about: ReactNode
  /** What comes after this one, if anything does. */
  then: string
  no: string
  onAnswer: (choices: Choice[]) => void
  onCancel: () => void
}

/** An older change can have thousands. Those not shown yet are kept. */
const STEP = 50

/** Asks about each thing that is different by now, but once about all that they only checked. The person's own version stays unless they say otherwise. */
export function UndoChoices({ question: { call, conflicts, isAgain }, chosen, about, then, no, onAnswer, onCancel }: Props) {
  const { data, today, stale, readOnly } = useApp()
  const [putBack, setPutBack] = useState<ReadonlySet<string>>(() => {
    const before = new Map(chosen.filter((c) => !c.keep).map((c) => [c.id, JSON.stringify(c.now)]))
    return new Set(conflicts.filter((c) => before.get(c.id) === JSON.stringify(c.now)).map((c) => c.id))
  })
  const [most, setMost] = useState(STEP)
  const asked = useMemo(() => askedWords(conflicts, call, data.ledger, today, stale === null), [conflicts, call, data.ledger, today, stale])
  const form = useRef<HTMLFormElement>(null)
  const focusNext = useFocusNext(false)
  // Half of a transfer is asked about by itself, because the other half depends on it.
  const isAlike = (one: Asked) => one.conflict.isOnlyChecked && one.back !== null && one.half === null
  const checked = asked.filter(isAlike)
  const others = asked.filter((one) => !isAlike(one))
  const left = others.length - most
  // A job that is only in use, or one in an account closed since, is as it was left.
  const isChanged = conflicts.some((c) => c.canPutBack || JSON.stringify(c.now) !== JSON.stringify(c.leftAs))

  function choose(ids: string[], isOld: boolean) {
    const now = new Set(putBack)
    for (const id of ids) {
      if (isOld) now.add(id)
      else now.delete(id)
    }
    setPutBack(now)
  }

  function showMore() {
    setMost(most + STEP)
    // Focus goes to the first new one, since the button may be gone.
    focusNext(() => form.current?.querySelectorAll<HTMLElement>('.change')[most]?.querySelector('input'))
  }

  const haveChecked = `You have checked ${checked.length.toLocaleString('en-US')} of these since`
  return (
    <Panel title={others.length === 0 ? haveChecked : isChanged ? 'You have changed these since' : 'Some of this has to stay'}>
      {about}
      {isAgain && <Problem>{AGAIN}</Problem>}
      <form
        ref={form}
        onSubmit={(event) => {
          event.preventDefault()
          onAnswer(conflicts.map(({ table, id, now }) => ({ table, id, now, keep: !putBack.has(id) })))
        }}
      >
        {checked.length > 0 && (
          <>
            <RadioField
              legend={haveChecked}
              hideLegend={others.length === 0}
              options={[
                { value: 'keep', label: 'Keep them', hint: 'They stay as you have them now.' },
                { value: 'out', label: 'Take them out', hint: "They're taken out again, as if they had never been added." },
              ]}
              value={putBack.has(checked[0]!.conflict.id) ? 'out' : 'keep'}
              onChange={(value) => choose(checked.map((one) => one.conflict.id), value === 'out')}
            />
            <ul className="hint" aria-label="Those you have checked">
              {checked.map((one) => (
                <li key={one.conflict.id}>{one.title}</li>
              ))}
            </ul>
          </>
        )}
        {others.slice(0, most).map((one) => (
          <OneChoice key={one.conflict.id} asked={one} putBack={putBack} onChoose={(isOld) => choose([one.conflict.id], isOld)} />
        ))}
        {left > 0 && (
          <>
            <p className="hint">{count(left, 'other')} not shown yet. What you have now is kept for {left === 1 ? 'it' : 'them'} unless you choose otherwise.</p>
            <button type="button" className="button text start-line" onClick={showMore}>
              Show {Math.min(left, STEP)} more
            </button>
          </>
        )}
        <p className="hint">
          Everything else this changed is put back. {then}
        </p>
        <div className="actions">
          <button className="button" disabled={readOnly}>
            Undo
          </button>
          <button type="button" className="button text" onClick={onCancel}>
            {no}
          </button>
        </div>
      </form>
    </Panel>
  )
}

function OneChoice({ asked, putBack, onChoose }: { asked: Asked; putBack: ReadonlySet<string>; onChoose: (isOld: boolean) => void }) {
  const { conflict, title } = asked
  const { mine, old } = choiceWords(asked, putBack)
  const lines = (all: string[]) => all.map((line, i) => <span key={i}>{line}</span>)
  return (
    <div className="change">
      <RadioField
        legend={title}
        options={[
          { value: 'mine', label: 'Keep mine', hint: lines(mine) },
          ...(old === null ? [] : [{ value: 'old' as const, label: 'Put the old one back', hint: lines(old) }]),
        ]}
        value={putBack.has(conflict.id) ? 'old' : 'mine'}
        onChange={(value) => onChoose(value === 'old')}
      />
    </div>
  )
}
