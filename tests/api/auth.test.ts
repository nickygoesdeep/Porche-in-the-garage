import { generateKeyPair } from 'jose'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthError, ConfigError, verifyPerson, verifyRequest } from '../../api/_lib/auth.js'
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

/** The token itself must never reach the log. */
function expectLogged(token: string, ...args: unknown[]) {
  expect(console.warn).toHaveBeenCalledWith('token rejected', ...args)
  expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(token)
}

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
    const token = await t.token({ exp: Math.floor(Date.now() / 1000) - 60 })
    await expectRejected(`Bearer ${token}`)
    expectLogged(token, 'ERR_JWT_EXPIRED', 'exp', '')
  })

  it('rejects the wrong issuer', async () => {
    await expectRejected(`Bearer ${await t.token({ iss: 'https://evil.example.test/auth/v1' })}`)
  })

  it('rejects the wrong audience', async () => {
    const token = await t.token({ aud: 'someone-else' })
    await expectRejected(`Bearer ${token}`)
    expectLogged(token, 'ERR_JWT_CLAIM_VALIDATION_FAILED', 'aud', 'someone-else')
  })

  it.each(['sub', 'client_id', 'exp'])('rejects a token without %s', async (claim) => {
    await expectRejected(`Bearer ${await t.token({ [claim]: undefined })}`)
  })

  it.each([
    ['client_id', ''],
    ['client_id', 7],
    ['sub', ''],
  ])('rejects and records a %s of %j', async (claim, value) => {
    const token = await t.token({ [claim]: value })
    await expectRejected(`Bearer ${token}`)
    expectLogged(token, 'ERR_JWT_CLAIM_VALIDATION_FAILED', claim, '')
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

  it.each(['app.example.test', 'localhost:3000', 'ftp://app.example.test'])(
    'fails closed when PUBLIC_ORIGIN is %s',
    async (value) => {
      vi.stubEnv('PUBLIC_ORIGIN', value)
      await expect(verifyRequest(request(), t.keys)).rejects.toBeInstanceOf(ConfigError)
    },
  )

  it('does not report a key set failure as a bad token', async () => {
    const broken = async () => {
      throw new Error('key set unreachable')
    }
    const token = await t.token()
    await expect(verifyRequest(request(`Bearer ${token}`), broken)).rejects.toThrow('key set unreachable')
  })
})

describe('verifyPerson', () => {
  it('is for people, and verifyRequest is for AIs: neither takes the other’s token', async () => {
    const person = await t.token({ aud: 'authenticated', role: 'authenticated', sub: '11111111-1111-4111-8111-111111111111', client_id: undefined })
    await expect(verifyPerson(request(`Bearer ${person}`), t.keys)).resolves.toMatchObject({ userId: '11111111-1111-4111-8111-111111111111', signedInAt: null })
    await expectRejected(`Bearer ${person}`)
    await expect(verifyPerson(request(`Bearer ${await t.token()}`), t.keys)).rejects.toMatchObject({ status: 401 })
  })
})
