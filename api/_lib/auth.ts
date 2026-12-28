import { createRemoteJWKSet, errors, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from 'jose'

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

export function env(name: string): string {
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
export const supabaseUrl = () => env('SUPABASE_URL').replace(/\/+$/, '')
export const issuer = () => `${supabaseUrl()}/auth/v1`

let cached: { url: string; keys: JWTVerifyGetKey } | undefined

function remoteKeys(url: string): JWTVerifyGetKey {
  if (cached?.url !== url) cached = { url, keys: createRemoteJWKSet(new URL(url)) }
  return cached.keys
}

/** The claims of a token that Supabase signed for this audience and that is still good, or else throws `unauthorized`. */
async function verify(
  req: Request,
  audience: string,
  claims: string[],
  unauthorized: AuthError,
  keys?: JWTVerifyGetKey,
): Promise<{ token: string; payload: JWTPayload }> {
  const expected = { issuer: issuer(), audience }
  const token = /^Bearer +(\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1]
  if (!token) throw unauthorized

  try {
    const { payload } = await jwtVerify(token, keys ?? remoteKeys(`${expected.issuer}/.well-known/jwks.json`), {
      ...expected,
      algorithms: ALGORITHMS,
      requiredClaims: ['exp', ...claims],
    })
    for (const claim of claims) {
      const value = payload[claim]
      if (typeof value !== 'string' || !value) {
        throw new errors.JWTClaimValidationFailed(`unusable ${claim}`, payload, claim)
      }
    }
    return { token, payload }
  } catch (error) {
    if (!TOKEN_ERRORS.some((type) => error instanceof type)) throw error
    logRejection(error as errors.JOSEError)
    throw unauthorized
  }
}

/** An AI's token. One without a `client_id` is a person's, and is refused. */
export async function verifyRequest(
  req: Request,
  keys?: JWTVerifyGetKey,
): Promise<{ userId: string; clientId: string; token: string }> {
  const audience = env('MCP_AUDIENCE')
  const unauthorized = new AuthError(
    `Bearer resource_metadata="${publicOrigin()}/.well-known/oauth-protected-resource"`,
  )
  const { token, payload } = await verify(req, audience, ['sub', 'client_id'], unauthorized, keys)
  return { userId: payload.sub as string, clientId: payload.client_id as string, token }
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

/** When this person last really signed in, in seconds, or null if the token doesn't say. A renewed token is no sign-in. */
function lastSignIn(amr: unknown): number | null {
  const times = (Array.isArray(amr) ? amr : []).flatMap((entry) =>
    typeof entry?.method === 'string' && entry.method !== 'token_refresh' && Number.isFinite(entry.timestamp) ? [entry.timestamp as number] : [],
  )
  return times.length > 0 ? Math.max(...times) : null
}

/** A person's own token, from this app. One that names an app, whatever that name is, is an AI's: see `isAi`. */
export async function verifyPerson(
  req: Request,
  keys?: JWTVerifyGetKey,
): Promise<{ userId: string; isAi: boolean; signedInAt: number | null }> {
  const unauthorized = new AuthError('Bearer')
  const { payload } = await verify(req, 'authenticated', ['sub', 'role'], unauthorized, keys)
  if (payload.role !== 'authenticated' || !UUID.test(payload.sub!)) {
    console.warn('token rejected', 'not a person')
    throw unauthorized
  }
  return { userId: payload.sub!, isAi: 'client_id' in payload, signedInAt: lastSignIn(payload.amr) }
}

/** Records why a token was refused. Never the token; the audience only because it is not secret. */
function logRejection(error: errors.JOSEError) {
  const { claim, payload } = error as Partial<errors.JWTClaimValidationFailed>
  console.warn('token rejected', error.code, claim ?? '', claim === 'aud' ? payload?.aud : '')
}
