import { describe, expect, it, vi } from 'vitest'
import { decideConsent, loadConsent, type OAuthAuth } from '../../web/src/screens/Consent.js'

const signedIn = { data: { session: {} }, error: null }
const details = {
  authorization_id: 'abc123',
  redirect_uri: 'https://client.example.test/callback',
  client: { name: 'Test AI' },
}

function fakeAuth(overrides: { session?: unknown; details?: unknown; decision?: unknown } = {}) {
  const decision = overrides.decision ?? { data: {}, error: null }
  return {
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
    const auth = fakeAuth({ session: { data: { session: null }, error: null } })
    await expect(loadConsent(auth, 'abc123')).resolves.toEqual({ kind: 'signed-out' })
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
})
