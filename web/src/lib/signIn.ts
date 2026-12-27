import type { SupabaseClient } from '@supabase/supabase-js'

/** Returns an error message, or null when the browser is leaving for Google. */
export async function continueWithGoogle(
  auth: Pick<SupabaseClient['auth'], 'signInWithOAuth'>,
  redirectTo: string,
): Promise<string | null> {
  try {
    const { error } = await auth.signInWithOAuth({ provider: 'google', options: { redirectTo } })
    return error ? error.message : null
  } catch (error) {
    return error instanceof Error ? error.message : 'Something went wrong'
  }
}
