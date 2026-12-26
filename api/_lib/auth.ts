import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from 'jose'

/** Asymmetric only: a shared-secret token must never be accepted. */
const ALGORITHMS = ['ES256', 'RS256', 'EdDSA']

/** Failures that mean the token is bad. Anything else is our problem, not the caller's. */
const TOKEN_ERRORS = [
  errors.JWTExpired,
  errors.JWTClaimValidationFailed,
  errors.JWTInvalid,
  errors.JWSInvalid,
  errors.JWSSignatureVerificationFailed,
  errors.JOSEAlgNotAllowed,
  errors.JOSENotSupported,
  errors.JWKSNoMatchingKey,
  errors.JWKSMultipleMatchingKeys,
]

export class AuthError extends Error {
  readonly status = 401
  constructor(readonly wwwAuthenticate: string) {
    super('Sign-in required')
  }
}

export class ConfigError extends Error {}

function env(name: string): string {
  const value = process.env[name]
  if (!value) throw new ConfigError(`${name} is not set`)
  return value
}

export function publicOrigin(): string {
  const value = env('PUBLIC_ORIGIN')
  const url = URL.canParse(value) ? new URL(value) : undefined
  // Without a scheme, "localhost:3000" parses with the origin "null".
  if (url?.protocol !== 'http:' && url?.protocol !== 'https:') {
    throw new ConfigError('PUBLIC_ORIGIN must be an http or https address')
  }
  return url.origin
}
export const issuer = () => `${env('SUPABASE_URL').replace(/\/+$/, '')}/auth/v1`

let cached: { url: string; keys: JWTVerifyGetKey } | undefined

function remoteKeys(url: string): JWTVerifyGetKey {
  if (cached?.url !== url) cached = { url, keys: createRemoteJWKSet(new URL(url)) }
  return cached.keys
}

export async function verifyRequest(
  req: Request,
  keys?: JWTVerifyGetKey,
): Promise<{ userId: string; clientId: string; token: string }> {
  const expected = { issuer: issuer(), audience: env('MCP_AUDIENCE') }
  const unauthorized = new AuthError(
    `Bearer resource_metadata="${publicOrigin()}/.well-known/oauth-protected-resource"`,
  )

  const token = /^Bearer +(\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1]
  if (!token) throw unauthorized

  try {
    const { payload } = await jwtVerify(token, keys ?? remoteKeys(`${expected.issuer}/.well-known/jwks.json`), {
      ...expected,
      algorithms: ALGORITHMS,
      requiredClaims: ['exp', 'sub', 'client_id'],
    })
    for (const claim of ['sub', 'client_id']) {
      const value = payload[claim]
      if (typeof value !== 'string' || !value) {
        throw new errors.JWTClaimValidationFailed(`unusable ${claim}`, payload, claim)
      }
    }
    return { userId: payload.sub as string, clientId: payload.client_id as string, token }
  } catch (error) {
    if (!TOKEN_ERRORS.some((type) => error instanceof type)) throw error
    logRejection(error as errors.JOSEError)
    throw unauthorized
  }
}

/** Records why a token was refused. Never the token; the audience only because it is not secret. */
function logRejection(error: errors.JOSEError) {
  const { claim, payload } = error as Partial<errors.JWTClaimValidationFailed>
  console.warn('token rejected', error.code, claim ?? '', claim === 'aud' ? payload?.aud : '')
}
