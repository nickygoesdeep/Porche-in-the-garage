import { createHash, randomUUID } from 'node:crypto'
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTVerifyGetKey } from 'jose'
import { createDb, type Caller, type TestDb } from '../db/harness.js'

/** Never resolves on a real network. The tests answer every request to it themselves. */
export const BACKEND_URL = 'https://backend.test'

const HOUR = 3600

/** As Supabase words a refusal. */
const refuse = (status: number, error_code: string) => Response.json({ code: status, error_code, msg: 'Words of its own' }, { status })

/** Invented, and the only secret key there is here. */
export const SERVICE_KEY = 'fake-service-key'

/** What an AI's app gave when it asked to connect. */
export interface FakeClient {
  id: string
  name: string
  backTo: string
}
interface Asked {
  client: FakeClient
  /** Null while it waits for an answer. */
  answer: 'approve' | 'deny' | null
}

/**
 * Stands in for Supabase: the real migrations and access rules in an in-process Postgres, behind the
 * few REST and sign-in addresses the app calls. For tests only.
 */
export interface FakeBackend {
  db: TestDb
  /** Whoever presses "Continue with Google" next, or null to have Google turn them down. */
  signInAs(person: Caller | null): void
  /** Makes it this moment for the database and for sign-in, or the real one again. */
  setNow(now: Date | null): Promise<void>
  handle(request: Request): Promise<Response>
  /** What signs the tokens, for checking them as our own server does. */
  keys: JWTVerifyGetKey
  /** The next to press "Continue with Google" has this address and no account yet. */
  signUpAs(email: string): void
  /** A session of this person's, as another device of theirs would have it. */
  sessionFor(person: Caller): Promise<Record<string, string>>
  /** Makes every session of this person look this many seconds old, from the next token on. */
  signedInAgo(seconds: number): void
  /** An AI's app asks to connect. Returns the id of its request. */
  askToConnect(client: FakeClient): string
  /** What became of a request, and which apps this person still lets sign in. */
  answerTo(id: string): 'approve' | 'deny' | null
  consents(person: Caller): string[]
}

export async function createBackend(): Promise<FakeBackend> {
  const db = await createDb()
  const callers = new Map<string, Caller>()
  let next: Caller | null = null
  let ahead = 0
  let newEmail: string | null = null
  let signedInAgo = 0
  const requests = new Map<string, Asked>()
  /** Whose sign-in a code finishes, and what the browser that started it must prove. A code works once. */
  const codes = new Map<string, { caller: Caller; challenge: string }>()
  /** By person, then by client. */
  const consents = new Map<string, Map<string, FakeClient>>()
  const consentsOf = (sub: string) => consents.get(sub) ?? consents.set(sub, new Map()).get(sub)!
  const { publicKey, privateKey } = await generateKeyPair('ES256')
  const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), alg: 'ES256' }] })
  const exists = async (sub: string) => (await db.owner('select from auth.users where id = $1', [sub])).length > 0

  async function newSession(caller: Caller) {
    const now = Math.floor((Date.now() + ahead) / 1000)
    const expires_at = now + HOUR
    const access_token = await new SignJWT({
      iss: `${BACKEND_URL}/auth/v1`, aud: 'authenticated', sub: caller.sub, role: 'authenticated', exp: expires_at, session_id: randomUUID(),
      is_anonymous: false, amr: [{ method: 'oauth', timestamp: now - signedInAgo }],
    }).setProtectedHeader({ alg: 'ES256' }).sign(privateKey)
    const refresh_token = randomUUID()
    callers.set(access_token, caller)
    callers.set(refresh_token, caller)
    return { access_token, refresh_token, expires_at, expires_in: HOUR, token_type: 'bearer', user: userOf(caller) }
  }

  /** As it is written in an address. */
  async function sessionFor(caller: Caller): Promise<Record<string, string>> {
    const { user: _, ...session } = await newSession(caller)
    return Object.fromEntries(Object.entries(session).map(([key, value]) => [key, String(value)]))
  }

  const userOf = ({ sub }: Caller) => ({
    id: sub, aud: 'authenticated', role: 'authenticated', email: 'sam@example.test',
    app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z',
  })

  /** Asks the real hook, as Supabase does before it makes someone new. */
  async function hookSays(email: string): Promise<string | null> {
    const event = JSON.stringify({ metadata: { name: 'before-user-created' }, user: { id: randomUUID(), email, app_metadata: { provider: 'google' } } })
    const [row] = await db.asAuth((sql) => sql('select private.before_user_created($1::jsonb) as answer', [event]))
    return (row!.answer as { error?: { message: string } }).error?.message ?? null
  }

  async function handleAdmin(id: string, request: Request): Promise<Response> {
    if (request.headers.get('authorization') !== `Bearer ${SERVICE_KEY}`) return refuse(401, 'bad_jwt')
    if (!(await exists(id))) return refuse(404, 'user_not_found')
    if (request.method === 'DELETE') await db.deleteUser(id)
    return Response.json({ id })
  }

  function handleGrants(url: URL, request: Request, { sub }: Caller): Response {
    const mine = consentsOf(sub)
    if (request.method === 'GET') {
      return Response.json([...mine.values()].map((c) => ({ client: { id: c.id, name: c.name, uri: '', logo_uri: '' }, scopes: ['email'], granted_at: '2026-01-01T00:00:00Z' })))
    }
    if (mine.delete(url.searchParams.get('client_id') ?? '')) return new Response(null, { status: 204 })
    return refuse(404, 'oauth_consent_not_found')
  }

  async function handleRequest(id: string, request: Request, caller: Caller): Promise<Response> {
    const asked = requests.get(id)
    if (!asked || asked.answer) return refuse(404, 'oauth_authorization_not_found')
    const { client } = asked
    const goTo = (query: string) => ({ redirect_url: `${client.backTo}?${query}` })
    if (request.method === 'GET') {
      if (consentsOf(caller.sub).has(client.id)) {
        asked.answer = 'approve'
        return Response.json(goTo('code=again'))
      }
      return Response.json({
        authorization_id: id, redirect_uri: client.backTo, client: { id: client.id, name: client.name, uri: '', logo_uri: '' }, user: { id: caller.sub, email: userOf(caller).email }, scope: 'email',
      })
    }
    const { action } = (await request.json()) as { action: 'approve' | 'deny' }
    asked.answer = action
    if (action === 'approve') consentsOf(caller.sub).set(client.id, client)
    return Response.json(goTo(action === 'approve' ? 'code=1' : 'error=access_denied'))
  }

  async function handleAuth(path: string, url: URL, request: Request, caller: Caller | null): Promise<Response> {
    if (path === 'authorize') {
      const back = new URL(url.searchParams.get('redirect_to')!)
      const challenge = url.searchParams.get('code_challenge')
      const fail = (error_description: string) => {
        const said = { error: 'access_denied', error_description, error_code: '403' }
        // Supabase says it twice, and in the query and after the #.
        for (const [key, value] of Object.entries(said)) back.searchParams.set(key, value)
        back.hash = new URLSearchParams({ ...said, sb: '' }).toString()
      }
      const refusal = newEmail && (await hookSays(newEmail))
      if (refusal) fail(refusal)
      else if (!next) fail('Sign-in was cancelled')
      else if (challenge && url.searchParams.get('code_challenge_method') === 's256') {
        const code = randomUUID()
        codes.set(code, { caller: next, challenge })
        back.searchParams.set('code', code)
      } else {
        // An app that asks without a challenge gets the session itself in the address, as from Supabase.
        back.hash = new URLSearchParams(await sessionFor(next)).toString()
      }
      // Google's own page would be here.
      const script = `<script>location.replace(${JSON.stringify(back.href)})</script>`
      return new Response(script, { headers: { 'content-type': 'text/html' } })
    }
    if (path === 'token' && url.searchParams.get('grant_type') === 'pkce') {
      const { auth_code, code_verifier } = (await request.json()) as { auth_code: string; code_verifier: string }
      const started = codes.get(auth_code)
      if (!started) return refuse(404, 'flow_state_not_found')
      if (createHash('sha256').update(code_verifier).digest('base64url') !== started.challenge) return refuse(400, 'bad_code_verifier')
      codes.delete(auth_code)
      return Response.json(await newSession(started.caller))
    }
    if (path === 'token') {
      const { refresh_token } = (await request.json()) as { refresh_token: string }
      const owner = callers.get(refresh_token)
      if (owner && (await exists(owner.sub))) return Response.json(await newSession(owner))
      return refuse(400, 'refresh_token_not_found')
    }
    if (path === 'logout') return new Response(null, { status: 204 })
    if (path.startsWith('admin/users/')) return handleAdmin(path.slice(12), request)
    if (caller && !(await exists(caller.sub))) return refuse(403, 'user_not_found')
    if (path === 'user' && caller) return Response.json(userOf(caller))
    if (path === 'user/oauth/grants' && caller) return handleGrants(url, request, caller)
    if (path.startsWith('oauth/authorizations/') && caller) return handleRequest(path.split('/')[2]!, request, caller)
    return refuse(401, 'bad_jwt')
  }

  return {
    db,
    keys,
    sessionFor,
    signInAs(person) {
      next = person
      newEmail = null
      signedInAgo = 0
    },
    signUpAs(email) {
      newEmail = email
    },
    signedInAgo(seconds) {
      signedInAgo = seconds
    },
    askToConnect(client) {
      const id = randomUUID()
      requests.set(id, { client, answer: null })
      return id
    },
    answerTo: (id) => requests.get(id)!.answer,
    consents: ({ sub }) => [...consentsOf(sub).keys()],
    async setNow(now) {
      ahead = now ? now.getTime() - Date.now() : 0
      await db.setAhead(ahead)
    },
    async handle(request) {
      const url = new URL(request.url)
      const caller = callers.get(request.headers.get('authorization')?.replace('Bearer ', '') ?? '') ?? null
      if (url.pathname.startsWith('/auth/v1/')) return handleAuth(url.pathname.slice(9), url, request, caller)
      return db.api(caller, request)
    },
  }
}
