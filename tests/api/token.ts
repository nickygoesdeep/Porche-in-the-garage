import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose'
import { vi } from 'vitest'

export const ORIGIN = 'https://app.example.test'
export const ISSUER = 'https://project.example.test/auth/v1'
export const AUDIENCE = 'test-audience'
export const PUBLISHABLE_KEY = 'sb_publishable_test'

export function stubServerEnv() {
  vi.stubEnv('PUBLIC_ORIGIN', ORIGIN)
  vi.stubEnv('SUPABASE_URL', 'https://project.example.test')
  vi.stubEnv('MCP_AUDIENCE', AUDIENCE)
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', PUBLISHABLE_KEY)
}

export async function testKeys() {
  const { publicKey, privateKey } = await generateKeyPair('ES256')
  const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), alg: 'ES256' }] })

  /** A claim set to `undefined` is left out of the token. */
  function token(claims: Record<string, unknown> = {}, key: CryptoKey | Uint8Array = privateKey, alg = 'ES256') {
    const now = Math.floor(Date.now() / 1000)
    return new SignJWT({
      iss: ISSUER,
      aud: AUDIENCE,
      sub: 'user-1',
      client_id: 'client-1',
      iat: now,
      exp: now + 300,
      ...claims,
    })
      .setProtectedHeader({ alg })
      .sign(key)
  }

  return { keys, token }
}
