import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { APP_NAME } from '../../../core/src/config.js'
import type { Access } from '../../../data/agents.js'
import { ACCESS_OPTIONS, NEVER, WHO_YOU_ARE } from '../lib/accessWords.js'
import { decideConsent, loadConsent, signInWithGoogle, type ConsentRequest, type ConsentView } from '../lib/consent.js'
import { describeAddress } from '../lib/returnAddress.js'
import { supabase } from '../lib/supabase.js'
import { usePageReturn } from '../lib/usePageReturn.js'
import { BrandTop } from '../ui/BrandTop.js'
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
    <>
      <BrandTop />
      <main className="page narrow consent">
        <Title>Connect an AI</Title>
        {view.kind === 'loading' && <p role="status">Loading...</p>}
        {view.kind === 'error' && (
          <div className="card">
            {view.canRetry ? (
              <>
                <Problem>{view.message}</Problem>
                <button className="button outline" onClick={load}>
                  Try again
                </button>
                <OpenSettings />
              </>
            ) : (
              <NoWayOn problem={view.message} />
            )}
          </div>
        )}
        {view.kind === 'signed-out' && <SignInFirst error={view.error} />}
        {view.kind === 'ask' && <Ask request={view.request} />}
        {view.kind === 'returning' && <Returning url={view.url} />}
        <LegalLinks />
      </main>
    </>
  )
}

function SignInFirst({ error }: { error: string | null }) {
  const [failure, setFailure] = useState(error)
  const [leaving, setLeaving] = useState(false)
  usePageReturn(useCallback(() => setLeaving(false), []))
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
      <p className="lead">Sign in to see which app is asking to connect to your money in {APP_NAME}, and to choose what it may do.</p>
      {failure && <Problem>{failure}</Problem>}
      <button className="button" disabled={leaving} onClick={() => void signIn()}>
        Continue with Google
      </button>
    </>
  )
}

const OpenSettings = () => (
  <p>
    <a href="/settings">Open Settings</a>
  </p>
)

const NoWayOn = ({ problem }: { problem: string }) => (
  <div>
    <Problem>{problem}</Problem>
    <OpenSettings />
  </div>
)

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

/** Where the answer goes, what is odd about it, and then anything more to say. */
function Address({ url, children }: { url: string; children?: ReactNode }) {
  const { where, address, isLookAlike, isShortened } = describeAddress(url)
  return (
    <>
      <dl className="facts">
        <div>
          <dt>It will send you to</dt>
          <dd>{where}</dd>
        </div>
        <div>
          <dt>Address</dt>
          <dd className="address">{address}</dd>
        </div>
      </dl>
      {(isShortened || isLookAlike || children) && (
        <div className="near">
          {isShortened && <p className="hint">This address is very long, so only its start is shown.</p>}
          {isLookAlike && <Problem isNote>This name uses letters that can pass for others, so it may be made to look like a site you know.</Problem>}
          {children}
        </div>
      )}
    </>
  )
}

/** With large text on a narrow phone it breaks after the @, not in a word. */
const Email = ({ children }: { children: string }) => {
  const at = children.lastIndexOf('@') + 1
  return (
    <strong>
      {children.slice(0, at)}
      <wbr />
      {children.slice(at)}
    </strong>
  )
}

function Ask({ request }: { request: ConsentRequest }) {
  const [access, setAccess] = useState<Access>('read')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  /** Answered, and on the way to the app. An app on this device leaves this page open, and Back brings it back. */
  const [sent, setSent] = useState<{ choice: Access | 'none'; goTo: string } | null>(null)

  async function decide(choice: Access | 'none') {
    setBusy(true)
    const answer = await decideConsent(supabase!, request, choice)
    if ('problem' in answer) return setProblem(answer.problem)
    setSent({ choice, goTo: answer.goTo })
    window.location.assign(answer.goTo)
  }

  if (problem !== null) {
    return (
      <Outcome>
        <NoWayOn problem={problem} />
      </Outcome>
    )
  }
  if (sent) {
    const { name } = request
    return (
      <Outcome>
        <div className="near">
          <p>
            {sent.choice === 'none' ? `You turned ${name} down.` : sent.choice === 'read' ? `You let ${name} look.` : `You let ${name} look and suggest.`} Settings
            shows what it may do now.
          </p>
          <div>
            <p>
              <a href={sent.goTo}>Go to the app</a>, if it didn't open by itself.
            </p>
            <OpenSettings />
          </div>
        </div>
      </Outcome>
    )
  }
  return (
    <>
      <div className="card">
        <div className="near">
          <p>
            An app calling itself <strong>{request.name}</strong> wants to connect to the money of <Email>{request.email}</Email>.
          </p>
          <p className="hint">That is the name it gave. We can't check that it's true, so connect it only if you started this yourself.</p>
        </div>
        <Address url={request.backTo} />
      </div>
      <div className="card">
        <RadioField legend="What may it do?" options={ACCESS_OPTIONS} value={access} onChange={setAccess} />
        <div className="near">
          <p>{NEVER}</p>
          <p>{WHO_YOU_ARE}</p>
          <p className="hint">What it reads goes to the company that runs it, and is then under that company's terms. You can disconnect it in Settings.</p>
          <p className="hint">
            What it suggests is kept here until you delete your account, without its changes if you decline it. Disconnecting it or deleting something here
            doesn't delete what that company already has.
          </p>
        </div>
      </div>
      <div className="actions end">
        <button className="button" disabled={busy} onClick={() => void decide(access)}>
          {access === 'read' ? 'Let it look' : 'Let it look and suggest'}
        </button>
        <button className="button outline" disabled={busy} onClick={() => void decide('none')}>
          Don't connect
        </button>
      </div>
      <p className="hint">If this app already had access, "Don't connect" ends that access too.</p>
      <p role="status">{busy && 'One moment...'}</p>
    </>
  )
}

function Returning({ url }: { url: string }) {
  const [stopped, setStopped] = useState(false)
  if (stopped) {
    return (
      <Outcome>
        <div className="near">
          <p>You weren't sent on. To end an app's access for good, disconnect it in Settings.</p>
          <OpenSettings />
        </div>
      </Outcome>
    )
  }
  return (
    <>
      <p className="lead">An app you said yes to before wants to sign in again. Continue only if you started this yourself.</p>
      <div className="card">
        <Address url={url}>
          <p>Continuing doesn't change what it may do. Settings shows that, under Connected AIs.</p>
          <p>
            If the app can't see your money afterwards, look for "Finish disconnecting" beside its name in Settings and press it. Then connect it again from the app.
          </p>
          <OpenSettings />
        </Address>
      </div>
      <div className="actions end">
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
