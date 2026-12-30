import { useEffect, useMemo, useRef } from 'react'
import { useApp } from '../lib/app.js'
import { useFocusNext } from '../lib/focus.js'
import { toBlocks } from '../lib/logBlocks.js'
import { useAgentLog, useComingBack } from '../lib/useAgentLog.js'
import { useUndo, type Undoing } from '../lib/useUndo.js'
import { BackLink } from '../ui/BackLink.js'
import { Notices } from '../ui/Notices.js'
import { Problem } from '../ui/Problem.js'
import { Title } from '../ui/Title.js'
import { CallCard } from './ailog/CallCard.js'
import type { Pressing } from './ailog/Pressing.js'
import { UndoGroup } from './ailog/UndoGroup.js'

/** Everything connected AIs changed, newest first, each of which can be undone, and a whole piece of work at once. */
export function AiLog() {
  const { db, stale, writer } = useApp()
  const { state, start, showMore, recheck, reload } = useAgentLog(db)
  const undo = useUndo(recheck)
  const isBusy = undo.now?.isRunning ?? false
  const focusNext = useFocusNext(writer.saving || isBusy)
  const list = useRef<HTMLUListElement>(null)
  const held = undo.now?.at ?? null
  const blocks = useMemo(() => (state.kind === 'ready' ? toBlocks(state.calls, held) : []), [state, held])
  const asks = Boolean(undo.now?.asks)
  const isOnPage = blocks.some((b) => b.id === held || b.calls.some((c) => c.id === held))
  useComingBack(reload, isBusy || (asks && isOnPage) || (state.kind === 'ready' && state.more === 'loading'))
  // The log can have started afresh without it. Nobody can answer it then.
  const isGone = asks && !isOnPage && state.kind !== 'loading'
  useEffect(() => {
    if (!isGone) return
    undo.cancel()
    focusNext()
  }, [isGone])

  const find = (what: string) => () => list.current?.querySelector<HTMLElement>(what)

  /** The undo button that was pressed. With one of a group left there is none for all, so it is that one's, or the heading. */
  const undoButton = (at: string) => () => {
    const heading = find(`[data-call="${at}"]`)()
    const own = `[data-undo="${at}"]:enabled`
    return find(own)() ?? heading?.closest('li')?.querySelector<HTMLElement>('[data-undo]:enabled') ?? heading
  }

  async function more() {
    // Focus goes to the first new one, since the button may be gone.
    const first = await showMore()
    if (first) focusNext(find(`[data-call="${first}"]`))
  }

  /** What was pressed is gone, or was off while it ran. A question takes focus itself. */
  async function follow(running: Promise<Undoing | null>) {
    const ended = await running
    if (!ended || ended.asks) return
    focusNext(ended.wrong ? undoButton(ended.at) : find(`[data-call="${ended.at}"]`))
  }

  const pressing: Pressing = {
    undo,
    isBusy,
    press: (at, ids) => void follow(undo.start(at, ids)),
    answer: (choices, agreed) => void follow(undo.answer(choices, agreed)),
    cancel: () => {
      const { at } = undo.now!
      undo.cancel()
      focusNext(undoButton(at))
    },
  }

  return (
    <div className="decide column narrow">
      <BackLink to="/settings">Settings</BackLink>
      <Title>What AIs have changed</Title>
      <Notices />
      {state.kind === 'loading' && <p role="status">Loading...</p>}
      {state.kind === 'failed' && (
        <div className="card">
          <Problem>{stale === 'offline' ? "You're offline, so this can't be shown." : "This couldn't be loaded, so there may be changes that you can't see here."}</Problem>
          <button className="button outline" onClick={() => void start()}>
            Try again
          </button>
        </div>
      )}
      {state.kind === 'ready' && (
        <>
          <p className="lead">
            {state.calls.length === 0
              ? "Nothing an AI suggested has been approved yet. When you approve something, it's listed here and can be undone."
              : 'Newest first. Undoing puts things back as they were before that change.'}
          </p>
          <ul ref={list} className="cards log">
            {blocks.map((block) =>
              block.group ? (
                <UndoGroup key={block.id} block={block} pressing={pressing} />
              ) : (
                <CallCard key={block.id} call={block.calls[0]!} inGroup={false} pressing={pressing} />
              ),
            )}
          </ul>
          {state.more === 'failed' && <Problem>The rest couldn't be loaded. There is more than you see here.</Problem>}
          {state.next !== null && (
            <button className="button outline" disabled={state.more === 'loading'} onClick={() => void more()}>
              {state.more === 'loading' ? 'Loading...' : 'Show earlier changes'}
            </button>
          )}
        </>
      )}
    </div>
  )
}
