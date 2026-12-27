import type { SupabaseClient } from '@supabase/supabase-js'

/** What coming back from Google can leave in an address, and what a link made by someone else could put there. */
const LEFT_BEHIND = [
  'code', 'error', 'error_code', 'error_description', 'access_token', 'refresh_token', 'provider_token', 'provider_refresh_token',
  'expires_in', 'expires_at', 'token_type', 'sb', 'sb_flow_id',
]

/** The address with all of that taken out, or null when none of it was there. */
export function withoutSignIn(address: string): string | null {
  const url = new URL(address)
  const inQuery = LEFT_BEHIND.filter((key) => url.searchParams.has(key))
  const hash = new URLSearchParams(url.hash.slice(1))
  const isInHash = LEFT_BEHIND.some((key) => hash.has(key))
  if (inQuery.length === 0 && !isInHash) return null
  for (const key of inQuery) url.searchParams.delete(key)
  if (isInHash) url.hash = ''
  return url.href
}

/** A return from Google that signed nobody in. */
export interface FailedReturn {
  /** From the address or from Supabase, so it is only for choosing between our own words. */
  message: string
  /** The page it came back to. */
  path: string
}

type Auth = Pick<SupabaseClient['auth'], 'initialize'>

async function read(auth: Auth): Promise<FailedReturn | null> {
  // A sign-in that worked has taken its own code out of the address by the time this is done.
  const { error } = await auth.initialize()
  if (error) console.warn('sign-in return failed', error.name)
  const address = window.location.href
  const clean = withoutSignIn(address)
  if (clean === null) return null
  // Otherwise it would stay in the history, and be said again each time the page is opened.
  window.history.replaceState(window.history.state, '', clean)
  return { message: error?.message ?? '', path: new URL(address).pathname }
}

const answers = new WeakMap<Auth, Promise<FailedReturn | null>>()

/** Finishes a sign-in that comes back to this page. Whoever asks gets the same answer, although the address is read only once. */
export function signInReturn(auth: Auth): Promise<FailedReturn | null> {
  const known = answers.get(auth)
  if (known) return known
  const answer = read(auth)
  answers.set(auth, answer)
  return answer
}
