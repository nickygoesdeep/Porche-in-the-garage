import { useApp } from '../../lib/app.js'
import type { Block } from '../../lib/logBlocks.js'
import { agentName, plainText } from '../../lib/plainText.js'
import { asShown, farWords, stopWords } from '../../lib/useUndo.js'
import { DidDo } from '../../ui/EffectList.js'
import { Problem } from '../../ui/Problem.js'
import { CallCard } from './CallCard.js'
import type { Pressing } from './Pressing.js'
import { UndoQuestion } from './UndoQuestion.js'

interface Props {
  block: Block
  pressing: Pressing
}

const notShown = (n: number) => `${n === 1 ? "1 of these isn't" : `${n.toLocaleString('en-US')} of these aren't`} shown here`

/** What was approved from one piece of work, to undo all at once or one by one. */
export function UndoGroup({ block: { id, group, calls }, pressing }: Props) {
  const { readOnly } = useApp()
  const { approved, changedNothing, hasKept, title } = group!
  const at = pressing.undo.now?.at === id ? asShown(pressing.undo.now, approved, calls) : null
  const n = approved.length
  const onPage = new Set(calls.map((c) => c.id))
  const absent = approved.filter((a) => !onPage.has(a))
  const empty = absent.filter((a) => changedNothing.includes(a)).length
  const later = absent.length - empty
  const far = at && farWords(at)
  const wrong = at && stopWords(at)
  const heading = `log-${id}`
  const name = plainText(title, 100)
  return (
    <li className="card">
      <section aria-labelledby={heading}>
        <div className="work-head">
          <div className="from">
            <h2 id={heading} tabIndex={-1} data-call={id}>
              From {agentName(calls[0]!.agent)}
            </h2>
            <span className="hint">{n === 0 ? (hasKept ? 'Nothing left to undo' : 'All undone') : `${n.toLocaleString('en-US')} approved`}</span>
            {name && <p>“{name}”</p>}
          </div>
          {!at?.asks && (n > 1 || at?.isRunning) && (
            <button className="button outline" data-undo={id} aria-describedby={heading} disabled={readOnly || pressing.isBusy} onClick={() => pressing.press(id, approved)}>
              {/* Once the last is done it is still loading. */}
              {at?.isRunning ? `Undoing ${Math.min(at.done + 1, at.of)} of ${at.of}...` : `Undo all ${n}`}
            </button>
          )}
        </div>
        <DidDo done={at && far ? { text: far, before: at.before } : null} isUndo />
        {wrong && <Problem>{wrong}</Problem>}
        {at?.asks && <UndoQuestion asks={at.asks} inGroup more={at.left.length - 1} hasBegun={at.done > 0} pressing={pressing} />}
        {!at?.isRunning && (
          <>
            {empty > 0 && <p className="hint">{notShown(empty)}, because {empty === 1 ? 'it' : 'they'} changed nothing.</p>}
            {later > 0 && <p className="hint">{notShown(later)}.</p>}
          </>
        )}
        <ul className="calls">
          {calls.map((call) => (
            <CallCard key={call.id} call={call} inGroup pressing={pressing} />
          ))}
        </ul>
      </section>
    </li>
  )
}
