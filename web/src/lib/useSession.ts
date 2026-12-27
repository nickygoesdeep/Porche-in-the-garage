import { isAuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'
import { clearCopy, signedInUserId } from './savedCopy.js'
import { signInProblem } from './signIn.js'
import { clearUnsettled } from './unsettled.js'

export type Session =
  | { kind: 'loading' }
  | { kind: 'signed-out'; error: string | null }
  | { kind: 'signed-in'; userId: string }

/** Nothing about the person who was signed in stays on this device. */
function clearDevice() {
  clearCopy()
  clearUnsettled()
}

const signedOut = (error: string | null = null): Session => ({ kind: 'signed-out', error })

/** The session stored on this device, which may have expired and not be renewable without a connection. */
function storedSession(): Session | null {
  const userId = signedInUserId()
  return userId === null ? null : { kind: 'signed-in', userId }
}

async function findSession(auth: SupabaseClient['auth']): Promise<Session> {
  // A failed return from Google is reported only here.
  const { error: returned } = await auth.initialize()
  const { data, error } = await auth.getSession()
  if (returned) console.warn('sign-in return failed', returned.name)
  if (data.session) return { kind: 'signed-in', userId: data.session.user.id }
  const failure = error ?? returned
  if (failure) console.warn('no session', failure.name)
  if (isAuthRetryableFetchError(failure)) return storedSession() ?? signedOut()
  return signedOut(signInProblem(returned))
}

export function useSession(auth: SupabaseClient['auth']): Session {
  // Someone offline isn't kept waiting while Supabase tries to renew it.
  const [session, setSession] = useState<Session>(() => (navigator.onLine ? null : storedSession()) ?? { kind: 'loading' })

  useEffect(() => {
    let live = true
    // Signing out in another tab arrives here too.
    const { data } = auth.onAuthStateChange((event, current) => {
      if (event === 'INITIAL_SESSION') return
      if (event === 'SIGNED_OUT') clearDevice()
      setSession(current ? { kind: 'signed-in', userId: current.user.id } : signedOut())
    })
    const check = async () => {
      const found = await findSession(auth)
      if (!live) return
      if (found.kind === 'signed-out') clearDevice()
      setSession(found)
    }
    void check()
    const recheck = () => void check()
    window.addEventListener('online', recheck)
    return () => {
      live = false
      data.subscription.unsubscribe()
      window.removeEventListener('online', recheck)
    }
  }, [auth])

  return session
}

/** Signs out this device, with or without a connection. The `SIGNED_OUT` event does the rest. */
export async function signOut(auth: SupabaseClient['auth']): Promise<void> {
  clearDevice()
  const { error } = await auth.signOut({ scope: 'local' })
  if (error) console.warn('sign-out was not confirmed by the server', error.name)
}

/**
 * After the account is deleted: signs out, and leaves nothing of the app on this device, not even what holds nothing about
 * anyone. The copy of the app itself comes back with the next visit. The answer is whether all of it went.
 */
export async function forgetEverything(auth: SupabaseClient['auth']): Promise<boolean> {
  try {
    await signOut(auth)
    localStorage.clear()
    sessionStorage.clear()
    if ('caches' in window) await Promise.all((await caches.keys()).map((name) => caches.delete(name)))
    return true
  } catch (error) {
    console.warn('could not clear everything on this device', error instanceof Error ? error.name : 'unknown')
    return false
  }
}
