import { useApp } from '../../lib/app.js'
import type { Block } from '../../lib/logBlocks.js'
import { agentName, plainText } from '../../lib/plainText.js'
import { farWords, stopWords } from '../../lib/useUndo.js'
import { DidDo } from '../../ui/EffectList.js'
import { Problem } from '../../ui/Problem.js'
import { CallCard } from './CallCard.js'
import type { Pressing } from './Pressing.js'
import { UndoChoices } from './UndoChoices.js'

interface Props {
  block: Block
  /** Whether the log goes on after what is on the page. */
  hasMore: boolean
  pressing: Pressing
}

/** What was approved from one piece of work, to undo all at once or one by one. */
export function UndoGroup({ block: { id, group, calls }, hasMore, pressing }: Props) {
  const { readOnly } = useApp()
  const { approved, hasKept, title } = group!
  const at = pressing.undo.now?.at === id ? pressing.undo.now : null
  const n = approved.length
  const onPage = new Set(calls.map((c) => c.id))
  const absent = approved.filter((a) => !onPage.has(a)).length
  const far = at && farWords(at)
  const wrong = at && stopWords(at)
  const heading = `log-${id}`
  const name = plainText(title, 100)
  return (
    <li>
      <section aria-labelledby={heading}>
        <div className="from">
          <h2 id={heading} tabIndex={-1} data-call={id}>
            From {agentName(calls[0]!.agent)}
          </h2>
          <span className="hint">{n === 0 ? (hasKept ? 'Nothing left to undo' : 'All undone') : `${n.toLocaleString('en-US')} approved`}</span>
          {name && <p>“{name}”</p>}
        </div>
        <DidDo done={at && far ? { text: far, before: at.before } : null} />
        {wrong && <Problem>{wrong}</Problem>}
        {at?.asks && <UndoChoices question={at.asks} inGroup more={at.left.length - 1} onAnswer={pressing.answer} onCancel={pressing.cancel} />}
        {!at?.asks && (n > 1 || at?.isRunning) && (
          <button className="button outline" data-undo={id} aria-describedby={heading} disabled={readOnly || pressing.isBusy} onClick={() => pressing.press(id, approved)}>
            {/* Once the last is done it is still loading. */}
            {at?.isRunning ? `Undoing ${Math.min(at.done + 1, at.of)} of ${at.of}...` : `Undo all ${n}`}
          </button>
        )}
        {absent > 0 && !at?.isRunning && (
          <p className="hint">
            {absent === 1 ? "1 of these isn't" : `${absent.toLocaleString('en-US')} of these aren't`} shown here{hasMore ? '' : `, because ${absent === 1 ? 'it' : 'they'} changed nothing`}.
          </p>
        )}
        <ul className="cards">
          {calls.map((call) => (
            <CallCard key={call.id} call={call} inGroup pressing={pressing} />
          ))}
        </ul>
      </section>
    </li>
  )
}
