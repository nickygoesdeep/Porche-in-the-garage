import { isAuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js'
import { connectAgent, disconnectAgent, type Access } from '../../../data/agents.js'
import { WriteError } from '../../../data/writes.js'
import { agentName } from './plainText.js'
import { isSafeAddress } from './returnAddress.js'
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
  /** What is connected can't be told from any of these, so none of them says. */
  | { kind: 'error'; message: string; canRetry: boolean }

const record = (what: string, error: unknown) => console.warn(what, error instanceof Error ? error.name : 'unknown')

const over = (message: string): ConsentView => ({ kind: 'error', message, canRetry: false })
const UNREACHABLE: ConsentView = { kind: 'error', message: "We couldn't reach the sign-in service, so this request can't be shown.", canRetry: true }

export async function loadConsent({ auth }: Pick<SupabaseClient, 'auth'>, id: string | null): Promise<ConsentView> {
  // The id is placed in an API path, so anything but a plain token is refused.
  if (!id || !/^[\w-]{1,200}$/.test(id)) return over('This link is incomplete. Start again from your AI app.')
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
      return over("This request can't be opened. It may have already been answered, or have expired. Settings shows what is connected now.")
    }
    const backTo = 'authorization_id' in data ? data.redirect_uri : data.redirect_url
    if (!isSafeAddress(backTo)) return over("This app gave an address we can't safely send you to, so we stopped here. Settings shows what is connected now.")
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

const NOT_CONNECTED =
  'Something went wrong, so this app has no access to your money. If Settings has "Finish disconnecting" beside its name, press that first. Then start again from your AI app.'
const NOT_SURE =
  "Something went wrong, and we couldn't make sure that this app has no access to your money. Open Settings, then Connected AIs, and disconnect it if it is there."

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
    // It may have had access from before. Whoever says no to an app expects it to have none, and the page says so.
    const unsure = await takeBack()
    const goTo = await answer(db.auth, r.id, false)
    return unsure ?? (goTo === null ? { problem: "It has no access to your money, but we couldn't tell the app so. You can close this page." } : { goTo })
  }
  try {
    await connectAgent(db, { clientId: r.clientId, name: r.name, access })
  } catch (error) {
    record('could not save access', error)
    const unsure = await takeBack()
    // Without a definite refusal it may still be on its way, and arrive after being taken back.
    const isRefused = error instanceof WriteError && error.code !== 'failed'
    return unsure ?? { problem: isRefused ? NOT_CONNECTED : NOT_SURE }
  }
  const goTo = await answer(db.auth, r.id, true)
  return goTo === null ? ((await takeBack()) ?? { problem: NOT_CONNECTED }) : { goTo }
}
