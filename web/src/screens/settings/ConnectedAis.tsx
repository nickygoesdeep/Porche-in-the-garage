import { useEffect, useState } from 'react'
import { useApp } from '../../lib/app.js'
import { agentName } from '../../lib/plainText.js'
import { closeSignIn, useAgents, type OpenSignIn } from '../../lib/useAgents.js'
import type { Words as Said } from '../../lib/jobWords.js'
import { usePanel } from '../../lib/usePanel.js'
import { linkTo } from '../../lib/useRoute.js'
import { Problem } from '../../ui/Problem.js'
import { Words } from '../../ui/Words.js'
import { AgentRow } from './AgentRow.js'
import { HowToConnect } from './HowToConnect.js'

/** Which AIs can read this person's money, and what each may do. */
export function ConnectedAis() {
  const { stale } = useApp()
  const { state, reload } = useAgents()
  const panel = usePanel()
  const [said, setSaid] = useState<Said | null>(null)
  // What was said belongs to the last change, so it goes when another begins.
  useEffect(() => {
    if (panel.open !== null) setSaid(null)
  }, [panel.open])
  /** Being disconnected now, so not yet something left over. */
  const [ending, setEnding] = useState<string | null>(null)

  return (
    <section className="card" aria-labelledby="connected-ais">
      <h2 id="connected-ais">Connected AIs</h2>
      {state.kind === 'loading' && <p role="status">Loading...</p>}
      {state.kind === 'failed' && (
        <>
          <Problem>
            {stale === 'offline'
              ? "You're offline, so we can't show which AIs are connected. Any that are still have their access."
              : "We couldn't load which AIs are connected. Any that are still have their access."}
          </Problem>
          {stale !== 'offline' && (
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
          <ul className="agents">
            {state.agents.map((agent) => (
              <AgentRow
                key={agent.clientId}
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
                <LeftOver key={signIn.clientId} signIn={signIn} onDone={async (words) => (await reload(), setSaid(words))} />
              ))}
          </ul>
        </>
      )}
      <div role="status">{said && <Words said={said} />}</div>
      <a {...linkTo('/settings/ai-log')} className="button text start-line">
        See what AIs have changed
      </a>
      <HowToConnect />
    </section>
  )
}

/** Its access is off, but Supabase would still let it sign in. */
function LeftOver({ signIn: { clientId, name }, onDone }: { signIn: OpenSignIn; onDone: (said: Said) => Promise<void> }) {
  const { db, stale } = useApp()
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
      <p>It has no access: it can't see or change anything. It can still sign in as you, though, which shows it the name, picture and email address of your Google account.</p>
      {state === 'failed' && <Problem>That didn't go through. It still has no access to your money. Try again.</Problem>}
      <button
        className="button text start-line"
        disabled={state === 'busy' || stale !== null}
        aria-label={`Finish disconnecting ${shown}`}
        onClick={() => void finish()}
      >
        Finish disconnecting
      </button>
    </li>
  )
}
