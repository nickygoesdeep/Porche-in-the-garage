import { useMemo, useRef, useState } from 'react'
import type { AgentCall } from '../../../../data/agentLog.js'
import { inShort, wordsOrNone } from '../../lib/agentWords.js'
import { useApp } from '../../lib/app.js'
import { useFocusNext } from '../../lib/focus.js'
import { agentName, plainText } from '../../lib/plainText.js'
import { undoneWords } from '../../lib/undoWords.js'
import { stopWords } from '../../lib/useUndo.js'
import { useWhen } from '../../lib/useWhen.js'
import { DidDo } from '../../ui/EffectList.js'
import { Facts } from '../../ui/Facts.js'
import { Problem } from '../../ui/Problem.js'
import { Words } from '../../ui/Words.js'
import type { Pressing } from './Pressing.js'
import { UndoChoices } from './UndoChoices.js'

const FEW = 5
/** One call can have written thousands of rows, and drawing them all at once would freeze the page. */
const STEP = 100

/** What one approved suggestion changed, or one change that an AI made itself. In a group it has no name of its own. */
export function CallCard({ call, inGroup, pressing }: { call: AgentCall; inGroup: boolean; pressing: Pressing }) {
  const { data, today, readOnly } = useApp()
  const when = useWhen()
  const focusNext = useFocusNext(false)
  const [most, setMost] = useState(FEW)
  const card = useRef<HTMLLIElement>(null)
  const all = useMemo(() => wordsOrNone(call, data.ledger, today), [call.changes, data.ledger, today])
  const shown = all.slice(0, most)
  const left = all.length - shown.length
  const [Heading, Under] = inGroup ? (['h3', 'h4'] as const) : (['h2', 'h3'] as const)
  const at = pressing.undo.now?.at === call.id ? pressing.undo.now : null
  const isRunning = at?.isRunning ?? false
  const approved = `Approved ${when(call.at)}`
  const undone = call.undoneAt && undoneWords(call.kept, when(call.undoneAt))
  // Only the log says that it is undone, whatever came back.
  const done = at && !isRunning && undone ? { text: undone, before: at.before } : null
  const wrong = at && !undone && stopWords(at)
  const group = plainText(call.group?.title, 100)

  return (
    <li ref={card} className="card">
      <div>
        <Heading tabIndex={-1} data-call={call.id}>
          {inGroup ? approved : agentName(call.agent)}
        </Heading>
        {!inGroup && <span className="hint">{call.group ? approved : `Changed directly ${when(call.at)}`}</span>}
        {!inGroup && group && <p>“{group}”</p>}
      </div>
      {shown.map(({ title, facts }, i) => (
        <div key={i} className="change">
          <Under tabIndex={-1}>{title}</Under>
          <Facts facts={facts} />
        </div>
      ))}
      {left > 0 && (
        <button
          className="button text start-line"
          onClick={() => {
            setMost(most + STEP)
            // Focus goes to the first new one, since the button may be gone.
            focusNext(() => card.current?.querySelectorAll<HTMLElement>(`.change > ${Under}`)[most])
          }}
        >
          {left > STEP ? `Show ${STEP} more of the other ${left.toLocaleString('en-US')}` : `Show the other ${left}`}
        </button>
      )}
      <DidDo done={done} isUndo />
      {undone && !done && <Words said={{ tone: 'good', text: undone }} />}
      {wrong && <Problem>{wrong}</Problem>}
      {at?.asks ? (
        <UndoChoices question={at.asks} inGroup={false} more={0} hasBegun={false} onAnswer={pressing.answer} onCancel={pressing.cancel} />
      ) : (
        !undone && (
          <button
            className="button text start-line"
            data-undo={call.id}
            disabled={readOnly || pressing.isBusy}
            aria-label={`Undo: ${inShort(all)}`}
            onClick={() => pressing.press(call.id, [call.id])}
          >
            {isRunning ? 'Undoing...' : 'Undo'}
          </button>
        )
      )}
    </li>
  )
}
