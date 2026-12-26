import type { SupabaseClient } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'
import { APP_NAME } from '../../../core/src/config.js'
import { supabase } from '../lib/supabase.js'

export type OAuthAuth = Pick<
  SupabaseClient['auth'],
  'initialize' | 'getSession' | 'signInWithOAuth' | 'oauth'
>

export type ConsentView =
  | { kind: 'loading' }
  | { kind: 'signed-out'; error?: string }
  | { kind: 'ask'; clientName: string; redirectUri: string }
  | { kind: 'redirect'; url: string }
  | { kind: 'error'; message: string }

const message = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong')

export async function loadConsent(auth: OAuthAuth, authorizationId: string | null): Promise<ConsentView> {
  // The id is placed in an API path, so anything but a plain token is refused.
  if (!authorizationId || !/^[\w-]+$/.test(authorizationId)) {
    return { kind: 'error', message: 'This link is incomplete. Start again from your AI app.' }
  }
  try {
    // A failed return from Google is reported only here; getSession() just finds no session.
    const { error: returned } = await auth.initialize()
    if (returned) console.warn('sign-in return failed', returned.message)

    const session = await auth.getSession()
    if (session.error) return { kind: 'error', message: session.error.message }
    if (!session.data.session) {
      return { kind: 'signed-out', error: returned ? `Google sign-in did not finish: ${returned.message}` : undefined }
    }

    const { data, error } = await auth.oauth.getAuthorizationDetails(authorizationId)
    if (error) return { kind: 'error', message: error.message }
    if (!('authorization_id' in data)) return { kind: 'redirect', url: data.redirect_url }
    return { kind: 'ask', clientName: data.client.name, redirectUri: data.redirect_uri }
  } catch (error) {
    return { kind: 'error', message: message(error) }
  }
}

/** Returns an error message, or null when the browser is leaving for Google. */
export async function signInWithGoogle(
  auth: OAuthAuth,
  page: Pick<URL, 'origin' | 'pathname'>,
  authorizationId: string,
): Promise<string | null> {
  // Built afresh so an earlier failure left in the address does not come back with the retry.
  const redirectTo = `${page.origin}${page.pathname}?${new URLSearchParams({ authorization_id: authorizationId })}`
  try {
    const { error } = await auth.signInWithOAuth({ provider: 'google', options: { redirectTo } })
    return error ? error.message : null
  } catch (error) {
    return message(error)
  }
}

/** Returns an error message, or null when Supabase is sending the browser back to the client. */
export async function decideConsent(
  auth: OAuthAuth,
  authorizationId: string,
  decision: 'approve' | 'deny',
): Promise<string | null> {
  try {
    const { data, error } =
      decision === 'approve'
        ? await auth.oauth.approveAuthorization(authorizationId)
        : await auth.oauth.denyAuthorization(authorizationId)
    if (error) return error.message
    // supabase-js leaves the page only when it is given an address.
    return data?.redirect_url ? null : 'Sign-in did not say where to send you. Start again from your AI app.'
  } catch (error) {
    return message(error)
  }
}

const button = { minHeight: 44, minWidth: 120, marginRight: 12, marginBottom: 12, font: 'inherit' }

export function Consent() {
  const authorizationId = new URLSearchParams(window.location.search).get('authorization_id')
  const [view, setView] = useState<ConsentView>(
    supabase ? { kind: 'loading' } : { kind: 'error', message: 'Sign-in is not set up on this site yet.' },
  )
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  useEffect(() => {
    if (supabase) void loadConsent(supabase.auth, authorizationId).then(setView)
  }, [authorizationId])

  useEffect(() => {
    if (view.kind === 'redirect') window.location.assign(view.url)
  }, [view])

  async function signIn() {
    if (!supabase || !authorizationId) return
    setFailure(null)
    setFailure(await signInWithGoogle(supabase.auth, window.location, authorizationId))
  }

  async function decide(decision: 'approve' | 'deny') {
    if (!supabase || !authorizationId) return
    setBusy(true)
    setFailure(null)
    const error = await decideConsent(supabase.auth, authorizationId, decision)
    if (error) {
      setFailure(error)
      setBusy(false)
    }
  }

  return (
    <main>
      <h1>Connect an AI to {APP_NAME}</h1>
      {view.kind === 'loading' && <p>Loading...</p>}
      {view.kind === 'redirect' && <p>Returning you to your AI app...</p>}
      {view.kind === 'error' && <p role="alert">{view.message}</p>}
      {view.kind === 'signed-out' && (
        <>
          {view.error && <p role="alert">{view.error}</p>}
          <p>Sign in to continue.</p>
          <button style={button} onClick={signIn}>
            Sign in with Google
          </button>
        </>
      )}
      {view.kind === 'ask' && (
        <>
          <p>
            <strong>{view.clientName}</strong> wants to connect to your account.
          </p>
          <p>
            It will send you back to: <code style={{ wordBreak: 'break-all' }}>{view.redirectUri}</code>
          </p>
          <p>Only approve if you started this yourself.</p>
          <button style={button} disabled={busy} onClick={() => decide('approve')}>
            Approve
          </button>
          <button style={button} disabled={busy} onClick={() => decide('deny')}>
            Deny
          </button>
        </>
      )}
      {failure && <p role="alert">{failure}</p>}
    </main>
  )
}
