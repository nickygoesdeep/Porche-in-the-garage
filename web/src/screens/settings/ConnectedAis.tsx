import { useEffect, useLayoutEffect, useState } from 'react'
import type { AccountTools } from '../../lib/accountTools.js'
import { agentName } from '../../lib/plainText.js'
import { count } from '../../lib/signed.js'
import { closeSignIn, useAgents, type OpenSignIn } from '../../lib/useAgents.js'
import type { Words as Said } from '../../lib/jobWords.js'
import { usePanel } from '../../lib/usePanel.js'
import { linkTo } from '../../lib/useRoute.js'
import { Icon } from '../../ui/Icon.js'
import { Problem } from '../../ui/Problem.js'
import { Words } from '../../ui/Words.js'
import { AgentRow } from './AgentRow.js'
import { HowToConnect } from './HowToConnect.js'

interface Props {
  tools: AccountTools
  /** Null when the money couldn't be loaded. */
  loadedAt: number | null
  /** How many suggestions there are to decide on. */
  waiting: number
  /** Told whether a form to change or disconnect one is open. */
  onForm?: (isOpen: boolean) => void
}

/** Which AIs can read this person's money, and what each may do. */
export function ConnectedAis({ tools, loadedAt, waiting, onForm }: Props) {
  const { db, isOffline } = tools
  const { state, reload } = useAgents(db, loadedAt)
  const panel = usePanel()
  const [said, setSaid] = useState<Said | null>(null)
  // What was said belongs to the last change, so it goes when another begins.
  useEffect(() => {
    if (panel.open !== null) setSaid(null)
  }, [panel.open])
  // The list can fail to load again, or come back without the one whose form was open.
  const isFormOpen = state.kind === 'ready' && state.agents.some((a) => panel.open?.endsWith(a.clientId))
  // Before it is drawn, so that there are never two filled buttons.
  useLayoutEffect(() => onForm?.(isFormOpen), [isFormOpen, onForm])
  /** Being disconnected now, so not yet something left over. */
  const [ending, setEnding] = useState<string | null>(null)

  return (
    <section className="card" aria-labelledby="connected-ais">
      <h2 id="connected-ais">Connected AIs</h2>
      {state.kind === 'loading' && <p role="status">Loading...</p>}
      {state.kind === 'failed' && (
        <>
          <Problem isNote={isOffline}>
            {isOffline
              ? "You're offline, so we can't show which AIs are connected. Any that are still have their access."
              : "We couldn't load which AIs are connected. Any that are still have their access."}
          </Problem>
          {!isOffline && (
            <button className="button outline" onClick={() => void reload()}>
              Try again
            </button>
          )}
        </>
      )}
      {state.kind === 'ready' && (
        <>
          {state.agents.length === 0 ? (
            <p>No AIs are connected, so none can see your money.</p>
          ) : (
            <p className="hint">These are the names the apps gave themselves. A change here counts from the AI's next request.</p>
          )}
        </>
      )}
      <div className="agent-lines">
        {state.kind === 'ready' && (
          <ul className="agents">
            {state.agents.map((agent) => (
              <AgentRow
                key={agent.clientId}
                tools={tools}
                agent={agent}
                panel={panel}
                onStart={() => {
                  setSaid(null)
                  setEnding(agent.clientId)
                }}
                onDone={async (words) => {
                  await reload()
                  setEnding(null)
                  setSaid(words)
                  if (words) panel.show(null)
                }}
              />
            ))}
            {state.openSignIns
              .filter((s) => s.clientId !== ending)
              .map((signIn) => (
                <LeftOver key={signIn.clientId} tools={tools} signIn={signIn} onDone={async (words) => (await reload(), setSaid(words))} />
              ))}
          </ul>
        )}
        <div role="status">{said && <Words said={said} />}</div>
        {/* The links lead to jobs and accounts by name, and connecting one can wait until the money loads. */}
        {loadedAt !== null && (
          <>
            {waiting > 0 && (
              <a {...linkTo('/suggestions')} className="go-line">
                <span>Look over {count(waiting, 'suggestion')}</span>
                <Icon name="next" />
              </a>
            )}
            <a {...linkTo('/settings/ai-log')} className="go-line">
              <span>See what AIs have changed</span>
              <Icon name="next" />
            </a>
            <HowToConnect />
          </>
        )}
      </div>
    </section>
  )
}

/** Its access is off, but Supabase would still let it sign in. */
function LeftOver({ tools: { db, isOffline }, signIn: { clientId, name }, onDone }: { tools: AccountTools; signIn: OpenSignIn; onDone: (said: Said) => Promise<void> }) {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const shown = agentName(name)
  async function finish() {
    setState('busy')
    if (!(await closeSignIn(db.auth, clientId))) return setState('failed')
    await onDone({ tone: 'good', text: `${shown} can no longer sign in.` })
  }
  return (
    <li>
      <h3>{shown}</h3>
      <p>It has no access to your money. It can still sign in as you, though, which shows it the name, picture and email address of your Google account.</p>
      {state === 'failed' && <Problem>That didn't go through. It still has no access to your money. Try again.</Problem>}
      <button
        className="button text start-line"
        disabled={state === 'busy' || isOffline}
        aria-label={`Finish disconnecting ${shown}`}
        onClick={() => void finish()}
      >
        Finish disconnecting
      </button>
    </li>
  )
}
