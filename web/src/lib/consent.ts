import { isAuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js'
import { connectAgent, disconnectAgent, type Access } from '../../../data/agents.js'
import { agentName } from './plainText.js'
import { continueWithGoogle, signInProblem } from './signIn.js'

/** An AI's app asking to connect. */
export interface ConsentRequest {
  id: string
  clientId: string
  /** What the app calls itself, tidied. */
  name: string
  /** The address it will send the person back to. */
  backTo: string
  /** Whose money it would be. */
  email: string
}

export type ConsentView =
  | { kind: 'loading' }
  | { kind: 'signed-out'; error: string | null }
  | { kind: 'ask'; request: ConsentRequest }
  /** Supabase remembers an earlier yes and has let the app sign in again, without saying which app it is. */
  | { kind: 'returning'; url: string }
  | { kind: 'error'; message: string; canRetry: boolean }

const record = (what: string, error: unknown) => console.warn(what, error instanceof Error ? error.name : 'unknown')

/** A page of its own, or an app on this device. Never something that would run here, or be readable on the way. */
export function isSafeAddress(address: unknown): address is string {
  if (typeof address !== 'string' || !URL.canParse(address)) return false
  const { protocol, hostname } = new URL(address)
  if (protocol === 'http:') return ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
  return !['javascript:', 'data:', 'vbscript:', 'blob:', 'file:', 'about:', 'filesystem:'].includes(protocol)
}

const over = (message: string): ConsentView => ({ kind: 'error', message, canRetry: false })
const UNREACHABLE: ConsentView = { kind: 'error', message: "We couldn't reach the sign-in service. Nothing has been connected.", canRetry: true }

export async function loadConsent({ auth }: Pick<SupabaseClient, 'auth'>, id: string | null): Promise<ConsentView> {
  // The id is placed in an API path, so anything but a plain token is refused.
  if (!id || !/^[\w-]{1,200}$/.test(id)) return over('This link is incomplete, so nothing has been connected. Start again from your AI app.')
  try {
    // A failed return from Google is reported only here; getSession() just finds no session.
    const { error: returned } = await auth.initialize()
    if (returned) record('sign-in return failed', returned)

    const session = await auth.getSession()
    if (session.error) {
      record('no session', session.error)
      return isAuthRetryableFetchError(session.error) ? UNREACHABLE : { kind: 'signed-out', error: null }
    }
    if (!session.data.session) return { kind: 'signed-out', error: signInProblem(returned) }

    const { data, error } = await auth.oauth.getAuthorizationDetails(id)
    if (error) {
      record('could not load a request to connect', error)
      if (isAuthRetryableFetchError(error)) return UNREACHABLE
      return over('This request is no longer open, so nothing has been connected. Start again from your AI app.')
    }
    const backTo = 'authorization_id' in data ? data.redirect_uri : data.redirect_url
    if (!isSafeAddress(backTo)) return over("This app gave an address we can't safely send you to, so nothing has been connected.")
    if (!('authorization_id' in data)) return { kind: 'returning', url: backTo }
    return { kind: 'ask', request: { id, clientId: data.client.id, name: agentName(data.client.name), backTo, email: data.user.email } }
  } catch (error) {
    record('could not open a request to connect', error)
    return UNREACHABLE
  }
}

/** Returns what to say, or null when the browser is leaving for Google. */
export function signInWithGoogle(auth: SupabaseClient['auth'], page: Pick<URL, 'origin' | 'pathname'>, id: string): Promise<string | null> {
  // Built afresh so an earlier failure left in the address does not come back with the retry.
  return continueWithGoogle(auth, `${page.origin}${page.pathname}?${new URLSearchParams({ authorization_id: id })}`)
}

/** Where Supabase says to go next, or null when it didn't say, or refused, or never answered. */
async function answer(auth: SupabaseClient['auth'], id: string, isYes: boolean): Promise<string | null> {
  try {
    // Without this it leaves the page by itself, before its address can be looked at.
    const options = { skipBrowserRedirect: true }
    const { data, error } = await (isYes ? auth.oauth.approveAuthorization(id, options) : auth.oauth.denyAuthorization(id, options))
    if (error) record('an answer to a request to connect was refused', error)
    else if (isSafeAddress(data?.redirect_url)) return data.redirect_url
    else console.warn('no safe address after answering a request to connect')
  } catch (error) {
    record('an answer to a request to connect got no reply', error)
  }
  return null
}

const NOT_CONNECTED = "Something went wrong, so it wasn't connected and has no access. Start again from your AI app."
const NOT_SURE =
  "Something went wrong, and we couldn't make sure that this app has no access. Open Settings, then Connected AIs, and disconnect it if it is there."

/**
 * Connects the app with this access, or with `none`, turns it down. What it may do is in our own table, which the database
 * asks on every call, so it is saved before Supabase is told yes, and taken back unless all of it worked.
 */
export async function decideConsent(db: SupabaseClient, r: ConsentRequest, access: Access | 'none'): Promise<{ goTo: string } | { problem: string }> {
  const takeBack = async (): Promise<{ problem: string } | null> => {
    try {
      await disconnectAgent(db, r.clientId)
      return null
    } catch (error) {
      record('could not take back access', error)
      return { problem: NOT_SURE }
    }
  }
  if (access === 'none') {
    // It may have had access from before.
    const unsure = await takeBack()
    const goTo = await answer(db.auth, r.id, false)
    return unsure ?? (goTo === null ? { problem: "It wasn't connected and has no access. You can close this page." } : { goTo })
  }
  try {
    await connectAgent(db, { clientId: r.clientId, name: r.name, access })
  } catch (error) {
    record('could not save access', error)
    return (await takeBack()) ?? { problem: NOT_CONNECTED }
  }
  const goTo = await answer(db.auth, r.id, true)
  return goTo === null ? ((await takeBack()) ?? { problem: NOT_CONNECTED }) : { goTo }
}
