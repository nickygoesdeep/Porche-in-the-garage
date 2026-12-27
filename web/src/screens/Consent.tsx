import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { APP_NAME } from '../../../core/src/config.js'
import type { Access } from '../../../data/agents.js'
import { ACCESS_OPTIONS, NEVER } from '../lib/accessWords.js'
import { decideConsent, loadConsent, signInWithGoogle, type ConsentRequest, type ConsentView } from '../lib/consent.js'
import { supabase } from '../lib/supabase.js'
import { RadioField } from '../ui/fields.js'
import { LegalLinks } from '../ui/LegalLinks.js'
import { Problem } from '../ui/Problem.js'
import { Title } from '../ui/Title.js'

const requestId = () => new URLSearchParams(window.location.search).get('authorization_id')

/** Where an AI's app sends someone to ask for access. Nothing happens here until they press a button. */
export function Consent() {
  const [view, setView] = useState<ConsentView>(
    supabase ? { kind: 'loading' } : { kind: 'error', message: 'Sign-in is not set up on this site yet.', canRetry: false },
  )
  const load = useCallback(() => {
    if (supabase) void loadConsent(supabase, requestId()).then(setView)
  }, [])
  useEffect(load, [load])

  return (
    <main className="page consent">
      <p className="brand">{APP_NAME}</p>
      <Title>Connect an AI</Title>
      {view.kind === 'loading' && <p role="status">Loading...</p>}
      {view.kind === 'error' && (
        <>
          <Problem>{view.message}</Problem>
          {view.canRetry && (
            <button className="button outline" onClick={load}>
              Try again
            </button>
          )}
        </>
      )}
      {view.kind === 'signed-out' && <SignInFirst error={view.error} />}
      {view.kind === 'ask' && <Ask request={view.request} />}
      {view.kind === 'returning' && <Returning url={view.url} />}
      <LegalLinks />
    </main>
  )
}

function SignInFirst({ error }: { error: string | null }) {
  const [failure, setFailure] = useState(error)
  const [leaving, setLeaving] = useState(false)
  async function signIn() {
    setLeaving(true)
    setFailure(null)
    const problem = await signInWithGoogle(supabase!.auth, window.location, requestId()!)
    if (problem === null) return
    setFailure(problem)
    setLeaving(false)
  }
  return (
    <>
      <p className="lead">An AI's app would like to connect to your money in {APP_NAME}. Sign in to see which one, and to choose what it may do.</p>
      {failure && <Problem>{failure}</Problem>}
      <button className="button" disabled={leaving} onClick={() => void signIn()}>
        Continue with Google
      </button>
    </>
  )
}

/** The end of it, in place of the question. Focus moves here, because the buttons are gone. */
function Outcome({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => ref.current?.focus(), [])
  return (
    <div ref={ref} tabIndex={-1} className="card">
      {children}
    </div>
  )
}

const Address = ({ url }: { url: string }) => (
  <dl className="card facts">
    <div>
      <dt>It will send you to</dt>
      <dd>{new URL(url).host || new URL(url).protocol}</dd>
    </div>
    <div>
      <dt>Full address</dt>
      <dd className="address">{url.split(/[?#]/)[0]}</dd>
    </div>
  </dl>
)

function Ask({ request }: { request: ConsentRequest }) {
  const [access, setAccess] = useState<Access>('read')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  async function decide(choice: Access | 'none') {
    setBusy(true)
    const answer = await decideConsent(supabase!, request, choice)
    if ('goTo' in answer) window.location.assign(answer.goTo)
    else setProblem(answer.problem)
  }

  if (problem !== null) {
    return (
      <Outcome>
        <Problem>{problem}</Problem>
        <p>
          <a href="/settings">Open Settings</a>
        </p>
      </Outcome>
    )
  }
  return (
    <>
      <div className="card">
        <p>
          An app calling itself <strong>{request.name}</strong> wants to connect to the money of <strong>{request.email}</strong>.
        </p>
        <p className="hint">That is the name it gave. We can't check that it's true, so connect it only if you started this yourself.</p>
      </div>
      <Address url={request.backTo} />
      <div className="card">
        <RadioField legend="What may it do?" options={ACCESS_OPTIONS} value={access} onChange={setAccess} />
        <p>{NEVER}</p>
        <p className="hint">What it reads goes to the company that runs it, and is then under that company's terms. You can disconnect it at any time in Settings.</p>
      </div>
      <div className="actions">
        <button className="button" disabled={busy} onClick={() => void decide(access)}>
          {access === 'read' ? 'Let it look' : 'Let it look and make changes'}
        </button>
        <button className="button outline" disabled={busy} onClick={() => void decide('none')}>
          Don't connect
        </button>
      </div>
      <p role="status">{busy && 'One moment...'}</p>
    </>
  )
}

function Returning({ url }: { url: string }) {
  const [stopped, setStopped] = useState(false)
  if (stopped) {
    return (
      <Outcome>
        <p>You weren't sent on. To end an app's access for good, disconnect it in Settings.</p>
        <p>
          <a href="/settings">Open Settings</a>
        </p>
      </Outcome>
    )
  }
  return (
    <>
      <p className="lead">An app you connected before wants to sign in again. Continue only if you started this yourself.</p>
      <Address url={url} />
      <div className="card">
        <p>What it may do stays as it is in Settings, under Connected AIs. If you disconnected it there, it still has no access.</p>
      </div>
      <div className="actions">
        <button className="button" onClick={() => window.location.assign(url)}>
          Continue
        </button>
        <button className="button outline" onClick={() => setStopped(true)}>
          Don't continue
        </button>
      </div>
    </>
  )
}
