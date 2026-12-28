import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { generateKeyPair } from 'jose'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import accountDelete, { handleDelete } from '../../api/account-delete.js'
import { ORIGIN, stubServerEnv, testKeys } from './token.js'

const SERVICE_KEY = 'fake-service-key'
const ME = '11111111-1111-4111-8111-111111111111'
const THEM = '22222222-2222-4222-8222-222222222222'

let t: Awaited<ReturnType<typeof testKeys>>
beforeAll(async () => {
  t = await testKeys()
})
let logs: ReturnType<typeof vi.spyOn>[]
beforeEach(() => {
  stubServerEnv()
  vi.stubEnv('SUPABASE_SERVICE_KEY', SERVICE_KEY)
  logs = (['log', 'info', 'warn', 'error'] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => {}))
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const ago = (seconds: number) => Math.floor(Date.now() / 1000) - seconds
/** What Supabase puts in a person's token. */
const person = (over: Record<string, unknown> = {}) =>
  t.token({ aud: 'authenticated', role: 'authenticated', sub: ME, client_id: undefined, is_anonymous: false, amr: [{ method: 'oauth', timestamp: ago(30) }], ...over })

const request = (token: string | null, over: { method?: string; origin?: string | null } = {}) => {
  const origin = over.origin === undefined ? ORIGIN : over.origin
  return new Request(`${ORIGIN}/api/account-delete`, {
    method: over.method ?? 'POST',
    headers: { ...(token && { authorization: `Bearer ${token}` }), ...(origin && { origin }) },
  })
}

/** Supabase's sign-in server, as far as deleting goes. `faults` says what becomes of the next deletes. */
function fakeAuth(...faults: ('refused' | 'broken' | 'late' | 'silent' | 'lost')[]) {
  const users = new Set([ME, THEM])
  const calls: string[] = []
  const answer = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const sent = new Request(input, init)
    const { pathname } = new URL(sent.url)
    expect(sent.headers.get('authorization')).toBe(`Bearer ${SERVICE_KEY}`)
    const id = pathname.replace('/auth/v1/admin/users/', '')
    calls.push(`${sent.method} ${id}`)
    const gone = () => Response.json({ code: 404, error_code: 'user_not_found', msg: 'User not found' }, { status: 404 })
    if (sent.method === 'GET') return users.has(id) ? Response.json({ id, email: 'sam@example.test' }) : gone()
    expect(await sent.json()).toEqual({ should_soft_delete: false })
    const fault = faults.shift()
    if (fault === 'refused') return Response.json({ code: 403, error_code: 'not_admin', msg: `may not delete ${id} sam@example.test` }, { status: 403 })
    if (fault === 'broken') return Response.json({ code: 500, msg: `could not delete ${id} sam@example.test` }, { status: 500 })
    if (fault === 'late' || fault === 'silent') {
      // Still at it, though the answer has come or never will.
      setTimeout(() => users.delete(id), 50)
      if (fault === 'silent') throw new DOMException('timed out', 'TimeoutError')
      return Response.json({ msg: 'gateway timeout' }, { status: 504 })
    }
    if (!users.delete(id)) return gone()
    if (fault === 'lost') throw new TypeError('fetch failed')
    return Response.json({})
  }
  return { users, calls, answer: answer as typeof fetch }
}
const remove = async (req: Request, auth = fakeAuth()) => {
  const res = await handleDelete(req, { keys: t.keys, fetch: auth.answer })
  return { status: res.status, body: (await res.json()) as unknown, res }
}

describe('/api/account-delete', () => {
  it('deletes the login of whoever the token names, and nobody else', async () => {
    const auth = fakeAuth()
    const { status, body, res } = await remove(request(await person()), auth)
    expect([status, body]).toEqual([200, { deleted: true }])
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('access-control-allow-origin')).toBeNull()
    expect([...auth.users]).toEqual([THEM])
  })

  it('takes the user from the token only, whatever else the request says', async () => {
    const auth = fakeAuth()
    const req = new Request(`${ORIGIN}/api/account-delete?user_id=${THEM}`, {
      method: 'POST', body: JSON.stringify({ user_id: THEM, sub: THEM }), headers: { authorization: `Bearer ${await person()}`, origin: ORIGIN },
    })
    expect((await remove(req, auth)).status).toBe(200)
    expect([...auth.users]).toEqual([THEM])
  })

  it.each([
    ['an AI', { client_id: 'client-1' }, 403],
    ['an AI with an empty client id', { client_id: '' }, 403],
    ['an AI with a null client id', { client_id: null }, 403],
    ['an expired token', { exp: ago(60) }, 401],
    ['a token that never expires', { exp: undefined }, 401],
    ['a token for something else', { aud: 'test-audience' }, 401],
    ['a token from elsewhere', { iss: 'https://evil.example.test/auth/v1' }, 401],
    ['no user', { sub: undefined }, 401],
    ['a user that is not an id', { sub: '../users' }, 401],
    ['another role', { role: 'service_role' }, 401],
    ['no role', { role: undefined }, 401],
  ])('refuses %s without asking Supabase', async (_name, claims, status) => {
    const auth = fakeAuth()
    expect((await remove(request(await person(claims)), auth)).status).toBe(status)
    expect(auth.calls).toEqual([])
  })

  it('refuses a forged token, a shared-secret one and none at all', async () => {
    const auth = fakeAuth()
    const forged = await t.token({ aud: 'authenticated', role: 'authenticated', sub: ME, client_id: undefined }, (await generateKeyPair('ES256')).privateKey)
    const shared = await t.token({ aud: 'authenticated', role: 'authenticated', sub: ME, client_id: undefined }, new TextEncoder().encode('a'.repeat(40)), 'HS256')
    for (const token of [forged, shared, 'not-a-token', null]) expect((await remove(request(token), auth)).status).toBe(401)
    expect(auth.calls).toEqual([])
  })

  it.each(['GET', 'PUT', 'DELETE', 'OPTIONS', 'HEAD'])('refuses %s', async (method) => {
    const auth = fakeAuth()
    const res = await handleDelete(request(await person(), { method }), { keys: t.keys, fetch: auth.answer })
    expect(res.status).toBe(405)
    expect(res.headers.get('allow')).toBe('POST')
    expect(auth.calls).toEqual([])
  })

  it.each([null, 'null', 'https://evil.example.test', `${ORIGIN}.evil.test`, 'http://app.example.test'])('refuses a request from %s', async (origin) => {
    const auth = fakeAuth()
    const { status, body } = await remove(request(await person(), { origin }), auth)
    expect([status, body]).toEqual([403, { error: 'wrong_origin' }])
    expect(auth.calls).toEqual([])
  })

  it.each([
    ['too long ago', [{ method: 'oauth', timestamp: ago(11 * 60) }]],
    ['only refreshed since', [{ method: 'token_refresh', timestamp: ago(5) }, { method: 'oauth', timestamp: ago(3600) }]],
    ['at a time still to come', [{ method: 'oauth', timestamp: ago(-3600) }]],
    ['at no known time', undefined],
    ['at a time that is not one', [{ method: 'oauth', timestamp: 'now' }, null, 'oauth']],
  ])('asks someone who signed in %s to do it again', async (_name, amr) => {
    const auth = fakeAuth()
    const { status, body } = await remove(request(await person({ amr })), auth)
    expect([status, body]).toEqual([403, { error: 'sign_in_again' }])
    expect([...auth.users]).toEqual([ME, THEM])
  })

  it('never says deleted when it is not, and works when tried again', async () => {
    const auth = fakeAuth('refused')
    const token = await person()
    const first = await remove(request(token), auth)
    expect([first.status, first.body]).toEqual([502, { error: 'not_deleted' }])
    expect([...auth.users]).toEqual([ME, THEM])
    expect((await remove(request(token), auth)).body).toEqual({ deleted: true })
    expect([...auth.users]).toEqual([THEM])
  })

  it.each(['late', 'silent', 'broken'] as const)('claims nothing when the login is still there after a delete that was %s', async (fault) => {
    const auth = fakeAuth(fault)
    const token = await person()
    const first = await remove(request(token), auth)
    expect([first.status, first.body]).toEqual([502, { error: 'unknown' }])
    if (fault !== 'broken') await vi.waitFor(() => expect([...auth.users]).toEqual([THEM]))
    expect((await remove(request(token), auth)).body).toEqual({ deleted: true })
  })

  it('finds out for itself when the answer to the delete is lost', async () => {
    expect((await remove(request(await person()), fakeAuth('lost'))).body).toEqual({ deleted: true })
  })

  it('says so again when it was deleted already, even long after signing in', async () => {
    const auth = fakeAuth()
    await remove(request(await person()), auth)
    const again = await remove(request(await person({ amr: [{ method: 'oauth', timestamp: ago(3000) }] })), auth)
    expect([again.status, again.body]).toEqual([200, { deleted: true }])
    expect([...auth.users]).toEqual([THEM])
  })

  it('claims nothing when Supabase cannot be reached', async () => {
    const down = (async () => {
      throw new TypeError('fetch failed')
    }) as typeof fetch
    const res = await handleDelete(request(await person()), { keys: t.keys, fetch: down })
    expect([res.status, await res.json()]).toEqual([502, { error: 'unknown' }])
  })

  it('does not take a wrong key, or any other refusal, for the user being gone', async () => {
    for (const status of [401, 403, 404]) {
      const odd = (async () => Response.json({ message: 'no' }, { status })) as typeof fetch
      const res = await handleDelete(request(await person()), { keys: t.keys, fetch: odd })
      expect([res.status, await res.json()], String(status)).toEqual([502, { error: 'unknown' }])
    }
  })

  it.each(['SUPABASE_SERVICE_KEY', 'SUPABASE_URL', 'PUBLIC_ORIGIN'])('fails closed without %s', async (name) => {
    vi.stubEnv(name, '')
    const auth = fakeAuth()
    const { status, body } = await remove(request(await person()), auth)
    expect([status, body]).toEqual([500, { error: 'server_error' }])
    expect(auth.calls).toEqual([])
  })

  it('records a failure without the token, the id, the address or the key', async () => {
    const token = await person()
    await remove(request(token), fakeAuth('refused'))
    await remove(request(await person({ exp: ago(60) })))
    await remove(request(await person({ aud: 'x' })))
    vi.stubEnv('SUPABASE_SERVICE_KEY', '')
    await remove(request(token))
    const said = JSON.stringify(logs.flatMap((log) => log.mock.calls))
    expect(said).toContain('account not deleted')
    for (const secret of [token, ME, 'sam@example.test', SERVICE_KEY]) expect(said).not.toContain(secret)
  })

  it('is what the address serves', async () => {
    expect((await accountDelete.fetch(request(null, { method: 'GET' }))).status).toBe(405)
  })
})

describe('the service key', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const filesIn = (dir: string): string[] =>
    readdirSync(join(root, dir)).flatMap((name) => {
      const path = join(dir, name)
      return statSync(join(root, path)).isDirectory() ? filesIn(path) : [path]
    })

  it('is named in one file of the app, which nothing else uses', () => {
    const sources = [...['api', 'core', 'data', 'web'].flatMap(filesIn), 'vite.config.ts', 'vercel.json']
    const naming = (pattern: RegExp) => sources.filter((file) => pattern.test(readFileSync(join(root, file), 'latin1')))
    expect(naming(/SERVICE_KEY|SERVICE_ROLE|SECRET_KEY/)).toEqual(['api/account-delete.ts'])
    // How such a key starts, only where one is refused.
    expect(naming(/sb_secret/).toSorted()).toEqual(['api/_lib/moneyDb.ts', 'web/build/siteBuild.ts'])
    expect(naming(/account-delete\.js/)).toEqual([])
    expect(naming(/auth\.admin/)).toEqual(['api/account-delete.ts'])
  })
})
