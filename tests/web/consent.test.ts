import { describe, expect, it, vi } from 'vitest'
import { decideConsent, loadConsent, signInWithGoogle, type OAuthAuth } from '../../web/src/screens/Consent.js'

const signedIn = { data: { session: {} }, error: null }
const details = {
  authorization_id: 'abc123',
  redirect_uri: 'https://client.example.test/callback',
  client: { name: 'Test AI' },
}

const decided = { data: { redirect_url: 'https://client.example.test/cb?code=1' }, error: null }
const signedOut = { data: { session: null }, error: null }

function fakeAuth(
  overrides: { init?: unknown; session?: unknown; details?: unknown; decision?: unknown; signIn?: () => unknown } = {},
) {
  const decision = overrides.decision ?? decided
  return {
    initialize: vi.fn(async () => overrides.init ?? { error: null }),
    signInWithOAuth: vi.fn(async () => (overrides.signIn ? overrides.signIn() : { data: {}, error: null })),
    getSession: vi.fn(async () => overrides.session ?? signedIn),
    oauth: {
      getAuthorizationDetails: vi.fn(async () => overrides.details ?? { data: details, error: null }),
      approveAuthorization: vi.fn(async () => decision),
      denyAuthorization: vi.fn(async () => decision),
    },
  } as unknown as OAuthAuth
}

describe('consent page', () => {
  it('shows the client name and redirect address', async () => {
    await expect(loadConsent(fakeAuth(), 'abc123')).resolves.toEqual({
      kind: 'ask',
      clientName: 'Test AI',
      redirectUri: 'https://client.example.test/callback',
    })
  })

  it.each([null, '', '../admin'])('refuses the authorization_id %j without calling the API', async (id) => {
    const auth = fakeAuth()
    await expect(loadConsent(auth, id)).resolves.toMatchObject({ kind: 'error' })
    expect(auth.oauth.getAuthorizationDetails).not.toHaveBeenCalled()
  })

  it('asks a signed-out visitor to sign in', async () => {
    const auth = fakeAuth({ session: signedOut })
    await expect(loadConsent(auth, 'abc123')).resolves.toEqual({ kind: 'signed-out' })
  })

  it('shows and records a failed return from Google sign-in', async () => {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const auth = fakeAuth({ init: { error: { message: 'access denied' } }, session: signedOut })
    await expect(loadConsent(auth, 'abc123')).resolves.toEqual({
      kind: 'signed-out',
      error: 'Google sign-in did not finish: access denied',
    })
    expect(log).toHaveBeenCalledWith('sign-in return failed', 'access denied')
    log.mockRestore()
  })

  it('sends Google back to this page with only the authorization_id', async () => {
    const auth = fakeAuth()
    const page = new URL('https://app.example.test/oauth/consent?authorization_id=abc123&error=x#error=access_denied')
    await expect(signInWithGoogle(auth, page, 'abc123')).resolves.toBeNull()
    expect(auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: 'https://app.example.test/oauth/consent?authorization_id=abc123' },
    })
  })

  it('reports a sign-in that fails to start', async () => {
    const page = new URL('https://app.example.test/oauth/consent')
    const returned = fakeAuth({ signIn: () => ({ data: null, error: { message: 'provider off' } }) })
    await expect(signInWithGoogle(returned, page, 'abc123')).resolves.toBe('provider off')
    const thrown = fakeAuth({
      signIn: () => {
        throw new Error('offline')
      },
    })
    await expect(signInWithGoogle(thrown, page, 'abc123')).resolves.toBe('offline')
  })

  it('shows an API error', async () => {
    const auth = fakeAuth({ details: { data: null, error: { message: 'expired' } } })
    await expect(loadConsent(auth, 'abc123')).resolves.toEqual({ kind: 'error', message: 'expired' })
  })

  it('redirects when consent was already given', async () => {
    const auth = fakeAuth({ details: { data: { redirect_url: 'https://client.example.test/cb' }, error: null } })
    await expect(loadConsent(auth, 'abc123')).resolves.toEqual({
      kind: 'redirect',
      url: 'https://client.example.test/cb',
    })
  })

  it('approves or denies, and reports a failure', async () => {
    const auth = fakeAuth()
    await expect(decideConsent(auth, 'abc123', 'approve')).resolves.toBeNull()
    expect(auth.oauth.approveAuthorization).toHaveBeenCalledWith('abc123')
    await expect(decideConsent(auth, 'abc123', 'deny')).resolves.toBeNull()
    expect(auth.oauth.denyAuthorization).toHaveBeenCalledWith('abc123')

    const failing = fakeAuth({ decision: { data: null, error: { message: 'nope' } } })
    await expect(decideConsent(failing, 'abc123', 'approve')).resolves.toBe('nope')
  })

  it.each(['approve', 'deny'] as const)('treats %s without a redirect address as an error', async (decision) => {
    const auth = fakeAuth({ decision: { data: {}, error: null } })
    await expect(decideConsent(auth, 'abc123', decision)).resolves.toMatch(/did not say where to send you/)
  })
})
