import { useEffect, useRef, useState, type FormEvent } from 'react'
import { APP_NAME } from '../../../core/src/config.js'
import type { AccountTools } from '../lib/accountTools.js'
import { afterEarlier, deleteAccount, type Deletion } from '../lib/deleteAccount.js'
import { continueWithGoogle } from '../lib/signIn.js'
import { BackLink } from '../ui/BackLink.js'
import { TextField } from '../ui/fields.js'
import { Problem } from '../ui/Problem.js'
import { Title } from '../ui/Title.js'
import { ExportMoney } from './settings/ExportMoney.js'

const WORD = 'delete'

interface Props {
  tools: AccountTools
  /** An earlier try got no answer. Kept by the app, since what is on screen can change completely once the account is gone. */
  isUnsure: boolean
  onUnsure: () => void
  onDeleted: () => void
}

export function DeleteAccount({ tools, isUnsure, onUnsure, onDeleted }: Props) {
  const { db, isOffline, writer } = tools
  const [email, setEmail] = useState<string | null>(null)
  const [typed, setTyped] = useState('')
  const [error, setError] = useState<string>()
  const [state, setState] = useState<'idle' | 'busy' | Exclude<Deletion, 'deleted'>>('idle')
  const [failure, setFailure] = useState<string | null>(null)
  const form = useRef<HTMLFormElement>(null)

  useEffect(() => {
    let live = true
    db.auth.getSession().then(
      ({ data }) => live && setEmail(data.session?.user.email ?? null),
      (reason: unknown) => console.warn('could not read who is signed in', reason instanceof Error ? reason.name : 'unknown'),
    )
    return () => void (live = false)
  }, [db])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (typed.trim().toLowerCase() !== WORD) {
      setError(`Type the word ${WORD}.`)
      form.current?.querySelector('input')?.focus()
      return
    }
    setError(undefined)
    // Nothing else may be saved while it is being deleted. A save still in doubt goes with the rest, so it can't stand in the way.
    const finish = writer.start()
    if (!finish && !writer.unconfirmed) return
    setState('busy')
    const outcome = await deleteAccount(db.auth)
    if (outcome === 'deleted') return onDeleted()
    finish?.()
    if (outcome === 'unknown') onUnsure()
    setState(afterEarlier(isUnsure ? 'unknown' : null, outcome))
  }

  async function signInAgain() {
    setFailure(await continueWithGoogle(db.auth, `${window.location.origin}/settings/delete-account`))
  }

  const isBusy = state === 'busy'
  // The answer can come after this was drawn afresh, which a change of layout does.
  const outcome = state === 'idle' && isUnsure ? 'unknown' : state
  return (
    <>
      <BackLink to="/settings">Settings</BackLink>
      <Title>Delete your account</Title>
      <p className="lead">
        This deletes the {APP_NAME} account{email ? ` of ${email}` : ''} for good. You can't undo it.
      </p>
      <section className="card" aria-labelledby="what-goes">
        <h2 id="what-goes">What happens</h2>
        <ul className="points">
          <li>Everything here is deleted: accounts, balances, transactions, jobs, check-ins, promises, rules and the log of what AIs changed. So is your sign-in.</li>
          <li>This device is signed out, and what the app kept on it is deleted.</li>
          <li>
            Your other devices find nothing here the next time they connect, and are signed out when their sign-in next needs renewing, usually within an hour.
            One that stays offline keeps its copy until it connects.
          </li>
          <li>Connected AIs lose their access to your money at once. What they have already read stays with the companies that run them.</li>
          <li>
            Some traces last longer: backups, the sign-in service's own logs, and your address on our list of who may join, if it's there. The privacy policy says more.
          </li>
          <li>A reminder you added to your calendar, and files you downloaded, are yours to delete.</li>
          <li>Your bank isn't touched. No real money moves.</li>
        </ul>
      </section>
      <section className="card" aria-labelledby="copy-first">
        <h2 id="copy-first">Keep a copy first</h2>
        <ExportMoney tools={tools} />
      </section>
      <section className="card" aria-labelledby="confirm">
        <h2 id="confirm">Delete it</h2>
        <p className="hint">If it's more than ten minutes since you signed in, you'll be asked to sign in with Google again first.</p>
        <form ref={form} noValidate onSubmit={(event) => void submit(event)}>
          <TextField label={`Type "${WORD}" to confirm`} value={typed} onChange={setTyped} error={error} />
          {state === 'sign_in_again' && <Problem>This needs a more recent sign-in. To go on, sign in with Google again, then finish here.</Problem>}
          {state === 'not_deleted' && <Problem>That was refused, so your account was not deleted. You can try again.</Problem>}
          {outcome === 'unknown' && (
            <Problem>We couldn't confirm that your account was deleted. It may or may not be gone. It's safe to press the button again to find out.</Problem>
          )}
          {failure && <Problem>{failure}</Problem>}
          {isOffline && <p className="hint">You're offline, so this can't be done now.</p>}
          <div className="actions">
            {state === 'sign_in_again' ? (
              <button type="button" className="button" onClick={() => void signInAgain()}>
                Sign in with Google again
              </button>
            ) : (
              <button className="button" disabled={isBusy || (writer.saving && !writer.unconfirmed) || isOffline}>
                {isBusy ? 'Deleting...' : 'Delete my account for good'}
              </button>
            )}
          </div>
          <p role="status">{isBusy && 'Deleting your account. Keep this open.'}</p>
        </form>
      </section>
    </>
  )
}
