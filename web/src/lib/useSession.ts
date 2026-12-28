import { isAuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js'
import { useEffect, useRef, useState } from 'react'
import { clearKeptTimezone } from './keptTimezone.js'
import { clearCopy, signedInUserId } from './savedCopy.js'
import { signInProblem } from './signIn.js'
import { signInReturn } from './signInReturn.js'
import { clearKept } from './useKeptHere.js'
import { clearUnsettled } from './unsettled.js'
import { goTo } from './useRoute.js'

export type Session =
  | { kind: 'loading' }
  | { kind: 'signed-out'; error: string | null }
  | { kind: 'signed-in'; userId: string }

/** Nothing about the person who was signed in stays on this device. */
function clearDevice() {
  clearCopy()
  clearUnsettled()
  clearKeptTimezone()
  clearKept()
}

/** They are signing out themselves, or deleting their account, so there is nothing to explain. */
let isLeaving = false

/** Tells the app in this browser's other tabs, which hear from Supabase only that nobody is signed in any more. */
const LEAVING = 'signing-out'
function tellOtherTabs() {
  const channel = new BroadcastChannel(LEAVING)
  channel.postMessage(null)
  channel.close()
}

const ENDED = "You were signed out. Sign in to carry on. Nothing is shown until you do, so that nobody else can see your money here."

const signedOut = (error: string | null = null): Session => ({ kind: 'signed-out', error })

/** The session stored on this device, which may have expired and not be renewable without a connection. */
function storedSession(): Session | null {
  const userId = signedInUserId()
  return userId === null ? null : { kind: 'signed-in', userId }
}

async function findSession(auth: SupabaseClient['auth']): Promise<Session> {
  const problem = signInProblem(await signInReturn(auth))
  const { data, error } = await auth.getSession()
  if (data.session) return { kind: 'signed-in', userId: data.session.user.id }
  if (error) console.warn('no session', error.name)
  return (isAuthRetryableFetchError(error) ? storedSession() : null) ?? signedOut(problem)
}

export function useSession(auth: SupabaseClient['auth']): Session {
  // Someone offline isn't kept waiting while Supabase tries to renew it.
  const [session, setSession] = useState<Session>(() => (navigator.onLine ? null : storedSession()) ?? { kind: 'loading' })

  /** Someone was signed in here when the app opened. */
  const wasSignedIn = useRef(signedInUserId() !== null)

  useEffect(() => {
    let live = true
    const ended = () => (wasSignedIn.current && !isLeaving ? ENDED : null)
    // They signed out in another tab, and this comes before the news that they have. There is nothing to explain here
    // either, and whoever signs in next starts from Home, not from the screen this was on.
    const leaving = new BroadcastChannel(LEAVING)
    leaving.onmessage = () => {
      wasSignedIn.current = false
      goTo('/')
    }
    // Signing out in another tab arrives here too.
    const { data } = auth.onAuthStateChange((event, current) => {
      if (event === 'INITIAL_SESSION') return
      if (event === 'SIGNED_OUT') clearDevice()
      setSession(current ? { kind: 'signed-in', userId: current.user.id } : signedOut(ended()))
      wasSignedIn.current = current !== null
    })
    const check = async () => {
      const found = await findSession(auth)
      if (!live) return
      if (found.kind === 'signed-out') clearDevice()
      const why = ended()
      setSession((now) => {
        if (found.kind !== 'signed-out' || found.error) return found
        // It may have been said already, when Supabase ended the session while it was being looked for.
        return signedOut(now.kind === 'signed-out' ? now.error : why)
      })
      wasSignedIn.current = found.kind === 'signed-in'
    }
    void check()
    const recheck = () => void check()
    window.addEventListener('online', recheck)
    return () => {
      live = false
      leaving.close()
      data.subscription.unsubscribe()
      window.removeEventListener('online', recheck)
    }
  }, [auth])

  return session
}

/** Signs out this device, with or without a connection. The `SIGNED_OUT` event does the rest. */
export async function signOut(auth: SupabaseClient['auth']): Promise<void> {
  isLeaving = true
  try {
    clearDevice()
    tellOtherTabs()
    const { error } = await auth.signOut({ scope: 'local' })
    if (error) console.warn('sign-out was not confirmed by the server', error.name)
  } finally {
    isLeaving = false
  }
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
