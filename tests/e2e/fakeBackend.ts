import { randomUUID } from 'node:crypto'
import { createDb, type Caller, type TestDb } from '../db/harness.js'

/** Never resolves on a real network. The tests answer every request to it themselves. */
export const BACKEND_URL = 'https://backend.test'

const HOUR = 3600

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')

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
}

export async function createBackend(): Promise<FakeBackend> {
  const db = await createDb()
  const callers = new Map<string, Caller>()
  let next: Caller | null = null
  let ahead = 0

  function newSession(caller: Caller) {
    const expires_at = Math.floor((Date.now() + ahead) / 1000) + HOUR
    const claims = { sub: caller.sub, role: 'authenticated', exp: expires_at, session_id: randomUUID() }
    const access_token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(claims)}.${encode('unsigned')}`
    const refresh_token = randomUUID()
    callers.set(access_token, caller)
    callers.set(refresh_token, caller)
    return { access_token, refresh_token, expires_at, expires_in: HOUR, token_type: 'bearer', user: userOf(caller) }
  }

  const userOf = ({ sub }: Caller) => ({
    id: sub, aud: 'authenticated', role: 'authenticated', email: 'sam@example.test',
    app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z',
  })

  async function handleAuth(path: string, url: URL, request: Request, caller: Caller | null): Promise<Response> {
    if (path === 'authorize') {
      const back = new URL(url.searchParams.get('redirect_to')!)
      if (next) {
        const { user: _, ...session } = newSession(next)
        back.hash = new URLSearchParams(Object.entries(session).map(([key, value]) => [key, String(value)])).toString()
      } else {
        back.hash = 'error=access_denied&error_description=Sign-in+was+cancelled'
      }
      // Google's own page would be here.
      const script = `<script>location.replace(${JSON.stringify(back.href)})</script>`
      return new Response(script, { headers: { 'content-type': 'text/html' } })
    }
    if (path === 'token') {
      const { refresh_token } = (await request.json()) as { refresh_token: string }
      const owner = callers.get(refresh_token)
      if (owner) return Response.json(newSession(owner))
      return Response.json({ code: 'refresh_token_not_found', message: 'Invalid Refresh Token' }, { status: 400 })
    }
    if (path === 'logout') return new Response(null, { status: 204 })
    if (path === 'user' && caller) return Response.json(userOf(caller))
    return Response.json({ code: 'bad_jwt', message: 'Invalid token' }, { status: 401 })
  }

  return {
    db,
    signInAs(person) {
      next = person
    },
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
