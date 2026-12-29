import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthRetryableFetchError } from '@supabase/supabase-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SIGNUPS_CLOSED } from '../../core/src/config.js'
import { decideConsent, loadConsent, signInWithGoogle, type ConsentRequest } from '../../web/src/lib/consent.js'
import { isSafeAddress } from '../../web/src/lib/returnAddress.js'
import { signInProblem } from '../../web/src/lib/signIn.js'

const signedIn = { data: { session: {} }, error: null }
const signedOut = { data: { session: null }, error: null }
const details = {
  authorization_id: 'abc123',
  redirect_uri: 'https://client.example.test/callback',
  client: { id: 'client-1', name: 'Test AI' },
  user: { id: 'me', email: 'sam@example.test' },
}
const BACK = 'https://client.example.test/cb?code=1'
const decided = { data: { redirect_url: BACK }, error: null }

/** The address the page was opened at. */
const openAt = (href: string) => vi.stubGlobal('window', { location: { href }, history: { state: null, replaceState: () => {} } })

let warn: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  openAt('https://app.example.test/oauth/consent?authorization_id=abc123')
})
afterEach(() => {
  warn.mockRestore()
  vi.unstubAllGlobals()
})

/** `grants` are the saves to our own table, in order, and how each ends. */
function fake(over: { init?: unknown; session?: unknown; details?: unknown; decision?: () => unknown; signIn?: () => unknown; off?: 'fails'; on?: 'fails' | 'refused' } = {}) {
  const happened: string[] = []
  const decision = (what: string) => async (_id: string, options: unknown) => {
    happened.push(what)
    expect(options).toEqual({ skipBrowserRedirect: true })
    return over.decision ? over.decision() : decided
  }
  const auth = {
    initialize: vi.fn(async () => over.init ?? { error: null }),
    signInWithOAuth: vi.fn(async () => (over.signIn ? over.signIn() : { data: {}, error: null })),
    getSession: vi.fn(async () => over.session ?? signedIn),
    oauth: {
      getAuthorizationDetails: vi.fn(async () => over.details ?? { data: details, error: null }),
      approveAuthorization: vi.fn(decision('approved')),
      denyAuthorization: vi.fn(decision('denied')),
    },
  }
  const failed = { data: null, error: { code: '', message: 'fetch failed' } }
  const from = () => ({
    update: (row: { revoked_at?: string; access?: string }) => {
      const isOff = row.revoked_at !== undefined
      const answer = async () => {
        happened.push(isOff ? 'off' : `on ${row.access}`)
        if (!isOff && over.on === 'refused') return { data: null, error: { code: '42501', message: 'no' } }
        return (isOff ? over.off : over.on) === 'fails' ? failed : { data: [{ id: 'g' }], error: null }
      }
      return { eq: () => ({ is: () => ({ select: answer }) }) }
    },
  })
  return { db: { auth, from } as unknown as SupabaseClient, auth, happened }
}
const request: ConsentRequest = { id: 'abc123', clientId: 'client-1', name: 'Test AI', backTo: details.redirect_uri, email: 'sam@example.test' }

describe('opening the consent page', () => {
  it('shows who asks, where it sends you back to, and who you are', async () => {
    await expect(loadConsent(fake().db, 'abc123')).resolves.toEqual({ kind: 'ask', request })
  })

  it('tidies a name made to mislead', async () => {
    const hostile = { ...details, client: { id: 'client-1', name: `\u202EGarage\n\nSecurity ${'x'.repeat(500)}` } }
    const view = await loadConsent(fake({ details: { data: hostile, error: null } }).db, 'abc123')
    expect(view.kind === 'ask' && view.request.name).toMatch(/^Garage Security x+…$/)
    expect(view.kind === 'ask' && view.request.name.length).toBe(60)
  })

  it.each([null, '', '../admin', 'a?b=c', 'a'.repeat(300)])('refuses the request %j without calling the API', async (id) => {
    const { db, auth } = fake()
    await expect(loadConsent(db, id)).resolves.toMatchObject({ kind: 'error', canRetry: false })
    expect(auth.oauth.getAuthorizationDetails).not.toHaveBeenCalled()
  })

  it('asks a signed-out visitor to sign in', async () => {
    await expect(loadConsent(fake({ session: signedOut }).db, 'abc123')).resolves.toEqual({ kind: 'signed-out', error: null })
  })

  it('says in its own words that Google sent someone back, never in those of the address', async () => {
    const text = 'Your account is locked. Call 555-0100'
    openAt(`https://app.example.test/oauth/consent?authorization_id=abc123&error_description=${encodeURIComponent(text)}`)
    const view = await loadConsent(fake({ init: { error: { name: 'AuthImplicitGrantRedirectError', message: text } }, session: signedOut }).db, 'abc123')
    expect(view).toMatchObject({ kind: 'signed-out', error: expect.stringContaining("didn't finish") })
    expect(JSON.stringify([view, warn.mock.calls])).not.toContain('locked')
  })

  it('has fixed words for a request that is over, and another try for a lost connection', async () => {
    const over = await loadConsent(fake({ details: { data: null, error: { name: 'AuthApiError', message: 'secret words', code: 'x' } } }).db, 'abc123')
    expect(over).toMatchObject({ kind: 'error', canRetry: false, message: expect.stringContaining('already been answered') })
    // It may have been answered with a yes, so nothing is said about what is connected.
    expect(JSON.stringify(over)).not.toMatch(/nothing has been|not connected|no access/i)
    const lost = await loadConsent(fake({ details: { data: null, error: new AuthRetryableFetchError('secret words', 0) } }).db, 'abc123')
    expect(lost).toMatchObject({ kind: 'error', canRetry: true })
    expect(JSON.stringify(lost)).not.toMatch(/nothing has been/i)
    expect(JSON.stringify([over, lost])).not.toContain('secret words')
  })

  it('does not follow by itself when Supabase already let a returning app in', async () => {
    const auth = fake({ details: { data: { redirect_url: BACK }, error: null } })
    await expect(loadConsent(auth.db, 'abc123')).resolves.toEqual({ kind: 'returning', url: BACK })
    const unsafe = fake({ details: { data: { redirect_url: 'javascript:alert(1)' }, error: null } })
    await expect(loadConsent(unsafe.db, 'abc123')).resolves.toMatchObject({ kind: 'error' })
  })
})

describe('deciding', () => {
  it('saves the access before it sends the approval', async () => {
    const { db, happened } = fake()
    await expect(decideConsent(db, request, 'read')).resolves.toEqual({ goTo: BACK })
    expect(happened).toEqual(['on read', 'approved'])
  })

  it('approves nothing when the access was refused, and makes sure there is none', async () => {
    const { db, happened } = fake({ on: 'refused' })
    await expect(decideConsent(db, request, 'suggest')).resolves.toMatchObject({ problem: expect.stringContaining('so this app has no access') })
    expect(happened).toEqual(['on suggest', 'off'])
  })

  it('does not claim there is no access when saving it got no answer, since it may still arrive', async () => {
    const { db, happened } = fake({ on: 'fails' })
    await expect(decideConsent(db, request, 'suggest')).resolves.toMatchObject({ problem: expect.stringContaining("couldn't make sure") })
    expect(happened).toEqual(['on suggest', 'off'])
  })

  it.each([
    ['is refused', () => ({ data: null, error: { name: 'AuthApiError', message: 'nope' } })],
    ['gets no answer', () => { throw new TypeError('fetch failed') }],
    ['says nowhere to go', () => ({ data: {}, error: null })],
    ['says somewhere unsafe to go', () => ({ data: { redirect_url: 'javascript:alert(1)' }, error: null })],
  ])('leaves no access when the approval %s', async (_name, decision) => {
    const { db, happened } = fake({ decision })
    const answer = await decideConsent(db, request, 'suggest')
    expect(answer).toMatchObject({ problem: expect.stringContaining('has no access') })
    expect(JSON.stringify(answer)).not.toContain('nope')
    expect(happened).toEqual(['on suggest', 'approved', 'off'])
  })

  it('says how to get out of a yes that only Supabase kept', async () => {
    const { db } = fake({ decision: () => { throw new TypeError('fetch failed') } })
    await expect(decideConsent(db, request, 'read')).resolves.toMatchObject({ problem: expect.stringContaining('"Finish disconnecting"') })
  })

  it('says so when it cannot be sure that access is off', async () => {
    const { db } = fake({ off: 'fails', decision: () => ({ data: null, error: { name: 'x', message: 'nope' } }) })
    await expect(decideConsent(db, request, 'suggest')).resolves.toMatchObject({ problem: expect.stringContaining('Connected AIs') })
  })

  it('ends any access it had before it says no', async () => {
    const { db, happened } = fake()
    await expect(decideConsent(db, request, 'none')).resolves.toEqual({ goTo: BACK })
    expect(happened).toEqual(['off', 'denied'])
  })

  it('has given no access when saying no does not get through', async () => {
    const { db } = fake({ decision: () => ({ data: null, error: { name: 'x', message: 'nope' } }) })
    await expect(decideConsent(db, request, 'none')).resolves.toMatchObject({ problem: expect.stringContaining('has no access') })
  })
})

describe('signing in from the consent page', () => {
  it('sends Google back to this page with only the request', async () => {
    const { auth, db } = fake()
    const page = new URL('https://app.example.test/oauth/consent?authorization_id=abc123&error=x#error=access_denied')
    await expect(signInWithGoogle(db.auth, page, 'abc123')).resolves.toBeNull()
    expect(auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: 'https://app.example.test/oauth/consent?authorization_id=abc123', queryParams: { prompt: 'select_account' } },
    })
  })

  it('reports a sign-in that fails to start, in its own words', async () => {
    const page = new URL('https://app.example.test/oauth/consent')
    const throws = () => {
      throw new Error('offline')
    }
    for (const signIn of [() => ({ data: null, error: { message: 'provider off' } }), throws]) {
      await expect(signInWithGoogle(fake({ signIn }).db.auth, page, 'abc123')).resolves.toMatch(/^Google sign-in didn't start/)
    }
  })
})

describe('why someone came back not signed in', () => {
  it('is kind to someone who may not sign up yet, and fixed for all else', () => {
    expect(signInProblem(null)).toBeNull()
    expect(signInProblem({ message: SIGNUPS_CLOSED })).toMatch(/isn't open to new people yet/)
    expect(signInProblem({ message: 'Your account is locked' })).toBe("Google sign-in didn't finish, so you're not signed in. You can try again.")
  })
})

it('only leaves for an address that is a site or an app', () => {
  for (const ok of [BACK, 'http://localhost:3000/cb', 'http://127.0.0.1:1/cb', 'someapp://callback']) expect(isSafeAddress(ok), ok).toBe(true)
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'blob:https://x', 'file:///etc', 'vbscript:x', 'http://client.example.test/cb', '/cb', '', undefined]) {
    expect(isSafeAddress(bad), String(bad)).toBe(false)
  }
})
