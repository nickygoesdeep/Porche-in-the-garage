import { useRef, useState } from 'react'
import { formatDay, todayIn } from '../../../core/src/dates.js'
import type { AgentCall } from '../../../data/agentLog.js'
import { undoAgentAction } from '../../../data/writes.js'
import { changeWords, type ChangeWords } from '../lib/agentWords.js'
import { useApp } from '../lib/app.js'
import { agentName } from '../lib/plainText.js'
import { useAgentLog } from '../lib/useAgentLog.js'
import { useSave } from '../lib/useSave.js'
import { BackLink } from '../ui/BackLink.js'
import { SaveError } from '../ui/Form.js'
import { Icon } from '../ui/Icon.js'
import { Problem } from '../ui/Problem.js'
import { Title } from '../ui/Title.js'
import { Words } from '../ui/Words.js'

/** Everything connected AIs changed, newest first, each of which can be undone. */
export function AiLog() {
  const { db, stale } = useApp()
  const { state, start, showMore, recheck } = useAgentLog(db)
  const list = useRef<HTMLUListElement>(null)

  async function more(shown: number) {
    // Focus goes to the first new one, since the button may be gone.
    if (await showMore()) requestAnimationFrame(() => list.current?.children[shown]?.querySelector('h2')?.focus())
  }

  return (
    <>
      <BackLink to="/settings">Settings</BackLink>
      <Title>What AIs have changed</Title>
      {state.kind === 'loading' && <p role="status">Loading...</p>}
      {state.kind === 'failed' && (
        <>
          <Problem>{stale === 'offline' ? "You're offline, so this can't be shown." : "This couldn't be loaded, so there may be changes that you can't see here."}</Problem>
          <button className="button outline" onClick={() => void start()}>
            Try again
          </button>
        </>
      )}
      {state.kind === 'ready' && (
        <>
          <p className="lead">
            {state.calls.length === 0
              ? "No AI has changed anything. If one ever does, you'll see it here, with what was there before."
              : 'Newest first. Undoing puts things back as they were before that change.'}
          </p>
          <ul ref={list} className="cards">
            {state.calls.map((call) => (
              <CallCard key={call.id} call={call} recheck={recheck} />
            ))}
          </ul>
          {state.more === 'failed' && <Problem>The rest couldn't be loaded. There is more than you see here.</Problem>}
          {state.next !== null && (
            <button className="button outline" disabled={state.more === 'loading'} onClick={() => void more(state.calls.length)}>
              {state.more === 'loading' ? 'Loading...' : 'Show earlier changes'}
            </button>
          )}
        </>
      )}
    </>
  )
}

/** One call can write thousands of rows. */
const FEW = 5

function CallCard({ call, recheck }: { call: AgentCall; recheck: (id: string) => Promise<void> }) {
  const { db, data, today, timezone, readOnly } = useApp()
  const save = useSave()
  const [showsAll, setShowsAll] = useState(false)
  const card = useRef<HTMLLIElement>(null)
  const all = changeWords(call, data.ledger, today)
  const shown = showsAll ? all : all.slice(0, FEW)
  const name = agentName(call.agent)
  const when = (at: string) => {
    const time = new Date(at)
    return `${formatDay(todayIn(timezone, time), today)}, ${time.toLocaleTimeString('en-US', { timeZone: timezone, hour: 'numeric', minute: '2-digit' })}`
  }

  async function undo() {
    const ok = await save.run({ set: () => undoAgentAction(db, call.id) })
    // Whatever was said about the undo, this is what is so.
    await recheck(call.id)
    if (ok) card.current?.querySelector('h2')?.focus()
  }

  return (
    <li ref={card} className="card">
      <div>
        <h2 tabIndex={-1}>{name}</h2>
        <span className="hint">{when(call.at)}</span>
      </div>
      {shown.map((change, i) => (
        <Change key={i} change={change} />
      ))}
      {all.length > shown.length && (
        <button className="button text start-line" onClick={() => setShowsAll(true)}>
          Show the other {all.length - FEW}
        </button>
      )}
      <SaveError save={save} />
      <div role="status">{call.undoneAt && <Words said={{ tone: 'good', text: `Undone ${when(call.undoneAt)}` }} />}</div>
      {!call.undoneAt && (
        <button
          className="button text start-line"
          disabled={readOnly || save.busy}
          aria-label={`Undo what ${name} did ${when(call.at)}`}
          onClick={() => void undo()}
        >
          {save.busy ? 'Undoing...' : 'Undo'}
        </button>
      )}
    </li>
  )
}

const Change = ({ change: { title, facts } }: { change: ChangeWords }) => (
  <div className="change">
    <h3>{title}</h3>
    {facts.length > 0 && (
      <dl className="facts">
        {facts.map(({ label, before, after }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {before !== null && (
                <span className="was">
                  <span className="unseen">Was </span>
                  {before} <Icon name="next" />
                  <span className="unseen">Now </span>
                </span>
              )}
              {after}
            </dd>
          </div>
        ))}
      </dl>
    )}
  </div>
)
