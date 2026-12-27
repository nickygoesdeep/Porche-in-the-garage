import type { SupabaseClient } from '@supabase/supabase-js'

export type Deletion =
  | 'deleted'
  /** This try did nothing: the last sign-in is too long ago, or has ended. */
  | 'sign_in_again'
  /** This try was refused. */
  | 'not_deleted'
  /** No clear answer came. Trying again is safe, and finds out. */
  | 'unknown'

/** Asks our own server to delete the person signed in. It says `deleted` only when the server is sure. */
export async function deleteAccount(auth: SupabaseClient['auth']): Promise<Deletion> {
  try {
    const { data, error } = await auth.getSession()
    if (error) {
      console.warn('no session to delete with', error.name)
      return 'unknown'
    }
    if (!data.session) return 'sign_in_again'
    const response = await fetch('/api/account-delete', { method: 'POST', headers: { authorization: `Bearer ${data.session.access_token}` } })
    const answer = (await response.json()) as { deleted?: unknown; error?: unknown }
    if (response.ok && answer.deleted === true) return 'deleted'
    console.warn('the account was not deleted', response.status)
    if (answer.error === 'sign_in_again') return 'sign_in_again'
    return ['not_deleted', 'wrong_origin', 'not_allowed'].includes(String(answer.error)) ? 'not_deleted' : 'unknown'
  } catch (error) {
    console.warn('no answer about deleting the account', error instanceof Error ? error.name : 'unknown')
    return 'unknown'
  }
}

/** How deleting went so far, for one person. */
export interface Tried {
  /** Some try got no answer, so it may still go through. */
  isUnsure: boolean
  /** What to say about the last try, or null while one is under way. */
  outcome: Exclude<Deletion, 'deleted'> | null
}

/** After a try. A refusal now doesn't settle an earlier try that never got an answer. */
export function afterTry(before: Tried | null, now: Exclude<Deletion, 'deleted'>): Tried {
  const isUnsure = now === 'unknown' || (before?.isUnsure ?? false)
  return { isUnsure, outcome: isUnsure && now === 'not_deleted' ? 'unknown' : now }
}
