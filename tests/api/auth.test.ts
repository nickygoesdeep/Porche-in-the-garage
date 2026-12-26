import { generateKeyPair } from 'jose'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthError, ConfigError, verifyRequest } from '../../api/_lib/auth.js'
import { ORIGIN, stubServerEnv, testKeys } from './token.js'

let t: Awaited<ReturnType<typeof testKeys>>
beforeAll(async () => {
  t = await testKeys()
})
beforeEach(() => {
  stubServerEnv()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const request = (authorization?: string) =>
  new Request(`${ORIGIN}/api/mcp`, { headers: authorization ? { authorization } : {} })

async function expectRejected(authorization?: string) {
  const error = await verifyRequest(request(authorization), t.keys).then(
    () => null,
    (e: unknown) => e,
  )
  expect(error).toBeInstanceOf(AuthError)
  expect(error).toMatchObject({
    status: 401,
    wwwAuthenticate: `Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource"`,
  })
}

describe('verifyRequest', () => {
  it('returns the user, client and token for a valid token', async () => {
    const token = await t.token()
    await expect(verifyRequest(request(`Bearer ${token}`), t.keys)).resolves.toEqual({
      userId: 'user-1',
      clientId: 'client-1',
      token,
    })
  })

  it('rejects a missing token', async () => {
    await expectRejected()
    await expectRejected('Bearer ')
    await expectRejected('Basic abc')
  })

  it('rejects a malformed token', async () => {
    await expectRejected('Bearer not-a-jwt')
  })

  it('rejects an expired token', async () => {
    await expectRejected(`Bearer ${await t.token({ exp: Math.floor(Date.now() / 1000) - 60 })}`)
  })

  it('rejects the wrong issuer', async () => {
    await expectRejected(`Bearer ${await t.token({ iss: 'https://evil.example.test/auth/v1' })}`)
  })

  it('rejects the wrong audience', async () => {
    await expectRejected(`Bearer ${await t.token({ aud: 'someone-else' })}`)
  })

  it.each(['sub', 'client_id', 'exp'])('rejects a token without %s', async (claim) => {
    await expectRejected(`Bearer ${await t.token({ [claim]: undefined })}`)
  })

  it('rejects a client_id that is not a non-empty string', async () => {
    await expectRejected(`Bearer ${await t.token({ client_id: '' })}`)
    await expectRejected(`Bearer ${await t.token({ client_id: 7 })}`)
  })

  it('rejects a token signed by another key', async () => {
    const { privateKey } = await generateKeyPair('ES256')
    await expectRejected(`Bearer ${await t.token({}, privateKey)}`)
  })

  it('rejects a symmetric algorithm', async () => {
    const secret = new TextEncoder().encode('a-shared-secret-of-at-least-32-bytes!')
    await expectRejected(`Bearer ${await t.token({}, secret, 'HS256')}`)
  })

  it.each(['SUPABASE_URL', 'MCP_AUDIENCE', 'PUBLIC_ORIGIN'])('fails closed without %s', async (name) => {
    vi.stubEnv(name, '')
    const token = await t.token()
    await expect(verifyRequest(request(`Bearer ${token}`), t.keys)).rejects.toBeInstanceOf(ConfigError)
  })

  it('does not report a key set failure as a bad token', async () => {
    const broken = async () => {
      throw new Error('key set unreachable')
    }
    const token = await t.token()
    await expect(verifyRequest(request(`Bearer ${token}`), broken)).rejects.toThrow('key set unreachable')
  })
})
