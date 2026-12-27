import { createClient } from '@supabase/supabase-js'
import type { JWTVerifyGetKey } from 'jose'
import { AuthError, ConfigError, env, publicOrigin, supabaseUrl, verifyPerson } from './_lib/auth.js'

/** Deleting can't be undone, so someone who finds an open app must sign in again first. In seconds. */
const RECENT = 10 * 60
/** A little ahead is a clock that is slightly wrong. */
const CLOCK_SLACK = 60
const TIMEOUT_MS = 10_000

type Answer =
  | 'wrong_origin' | 'not_allowed' | 'sign_in_again' | 'server_error'
  /** It is certain that the account is still there. */
  | 'not_deleted'
  /** It couldn't be found out. Trying again is safe. */
  | 'unknown'

const refuse = (status: number, error: Answer, headers?: HeadersInit) => Response.json({ error }, { status, headers })

/** What differs in a test. */
interface Outside {
  keys?: JWTVerifyGetKey
  fetch?: typeof fetch
}

/**
 * The only code with the service key, which passes every access rule. It is used for two things, both about the one
 * user named by the verified token: asking whether they still exist, and deleting them.
 */
function loginOf(userId: string, ask: typeof fetch) {
  const db = createClient(supabaseUrl(), env('SUPABASE_SERVICE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => ask(input, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) }) },
  })
  // The message can hold the id or the address, so only the code is recorded.
  const record = (what: string, error: { code?: string | undefined; status?: number | undefined }) => console.error(what, error.code ?? '', error.status ?? '')
  return {
    /** Null when it couldn't be found out. Only Supabase's own word for it counts as gone. */
    async exists(): Promise<boolean | null> {
      const { error } = await db.auth.admin.getUserById(userId)
      if (!error) return true
      if (error.code === 'user_not_found') return false
      record('could not look up an account', error)
      return null
    },
    /** Every table's rows go with the login, in the same database transaction, so it is all or nothing. */
    async remove(): Promise<void> {
      const { error } = await db.auth.admin.deleteUser(userId)
      if (error) record('account not deleted', error)
    },
  }
}

async function respond(req: Request, { keys, fetch: ask = fetch }: Outside): Promise<Response> {
  if (req.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } })
  try {
    // A browser always sends this with a POST, and no page can choose it.
    if (req.headers.get('origin') !== publicOrigin()) return refuse(403, 'wrong_origin')
    const { userId, isAi, signedInAt } = await verifyPerson(req, keys)
    if (isAi) return refuse(403, 'not_allowed')

    const login = loginOf(userId, ask)
    // First, so that someone whose answer was lost learns the truth, however long ago they signed in.
    const before = await login.exists()
    if (before === null) return refuse(502, 'unknown')
    if (before) {
      const age = signedInAt === null ? null : Date.now() / 1000 - signedInAt
      if (age === null || age > RECENT || age < -CLOCK_SLACK) return refuse(403, 'sign_in_again')
      await login.remove()
      // Whatever the delete said, this is what is so.
      const after = await login.exists()
      if (after !== false) return refuse(502, after ? 'not_deleted' : 'unknown')
    }
    return Response.json({ deleted: true })
  } catch (error) {
    if (error instanceof AuthError) return refuse(error.status, 'sign_in_again', { 'www-authenticate': error.wwwAuthenticate })
    console.error('account deletion failed', error instanceof ConfigError ? error.message : error instanceof Error ? error.name : 'unknown')
    return refuse(500, 'server_error')
  }
}

export async function handleDelete(req: Request, outside: Outside = {}): Promise<Response> {
  const res = await respond(req, outside)
  res.headers.set('cache-control', 'no-store')
  return res
}

export default { fetch: (req: Request) => handleDelete(req) }
