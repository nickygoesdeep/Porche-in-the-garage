import type { SupabaseClient } from '@supabase/supabase-js'
import { APP_NAME, SIGNUPS_CLOSED } from '../../../core/src/config.js'

/** Returns what to say, or null when the browser is leaving for Google. */
export async function continueWithGoogle(auth: Pick<SupabaseClient['auth'], 'signInWithOAuth'>, redirectTo: string): Promise<string | null> {
  let failure: unknown
  try {
    // Without this, Google passes someone it remembers straight through, as whichever account it likes. It asks for no password either way.
    const { error } = await auth.signInWithOAuth({ provider: 'google', options: { redirectTo, queryParams: { prompt: 'select_account' } } })
    if (!error) return null
    failure = error
  } catch (error) {
    failure = error
  }
  console.warn('sign-in did not start', failure instanceof Error ? failure.name : 'unknown')
  return "Google sign-in didn't start. Check your connection, then try again."
}

/**
 * Why someone came back from Google not signed in. The reason can arrive in the address, where anyone could write anything,
 * so it is never shown or recorded: it only chooses between our own words.
 */
export function signInProblem(returned: { message: string } | null): string | null {
  if (!returned) return null
  if (returned.message.includes(SIGNUPS_CLOSED)) {
    return `${APP_NAME} isn't open to new people yet, so no account was made. If you were told you can join, ask for the Google address you just used to be added, then try again.`
  }
  return "Google sign-in didn't finish, so you're not signed in. You can try again."
}
