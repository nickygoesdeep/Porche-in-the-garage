import { useMemo } from 'react'
import { formatCents } from '../../../../core/src/money.js'
import type { AgentCall } from '../../../../data/agentLog.js'
import { inShort, wordsOrNone } from '../../lib/agentWords.js'
import { useApp } from '../../lib/app.js'
import { AGAIN } from '../../lib/undoWords.js'
import type { Question, ShortQuestion } from '../../lib/useUndo.js'
import { useWhen } from '../../lib/useWhen.js'
import { Panel } from '../../ui/Panel.js'
import { Problem } from '../../ui/Problem.js'
import type { Pressing } from './Pressing.js'
import { UndoChoices } from './UndoChoices.js'

interface Props {
  asks: Question | ShortQuestion
  /** Asked for a whole group, so it has to say which one it is about. */
  inGroup: boolean
  /** How many others are undone after this one. */
  more: number
  /** Some of the group is undone already, and stays so. */
  hasBegun: boolean
  pressing: Pressing
}

/** What has to be answered before an undo goes on: first about what they changed since, and then about what it would leave. */
export function UndoQuestion({ asks, inGroup, more, hasBegun, pressing }: Props) {
  const { readOnly } = useApp()
  const about = inGroup ? <About call={asks.call} /> : null
  const then = more === 0 ? '' : `Then ${more === 1 ? 'the other one is' : `the other ${more} are`} undone too.`
  const no = hasBegun ? 'Stop here' : 'Cancel'
  if ('conflicts' in asks) {
    const chosen = pressing.undo.chosenFor(asks.call.id)
    return <UndoChoices question={asks} chosen={chosen} about={about} then={then} no={no} onAnswer={pressing.answer} onCancel={pressing.cancel} />
  }
  return (
    <Panel title={`This leaves your jobs with ${formatCents(asks.short)} more than you have. Undo anyway?`}>
      {about}
      {asks.isAgain && <Problem>{AGAIN}</Problem>}
      {then && <p className="hint">{then}</p>}
      <div className="actions">
        <button className="button" disabled={readOnly} onClick={() => pressing.answer(asks.choices, asks.short)}>
          Undo anyway
        </button>
        <button className="button text" onClick={pressing.cancel}>
          {no}
        </button>
      </div>
    </Panel>
  )
}

function About({ call }: { call: AgentCall }) {
  const { data, today } = useApp()
  const when = useWhen()
  const words = useMemo(() => inShort(wordsOrNone(call, data.ledger, today)), [call, data.ledger, today])
  return (
    <div>
      <p>{words}</p>
      <span className="hint">Approved {when(call.at)}</span>
    </div>
  )
}
