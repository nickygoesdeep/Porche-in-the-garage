import { AuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { afterEarlier, deleteAccount } from '../../web/src/lib/deleteAccount.js'

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
const auth = (session: unknown) => ({ getSession: async () => session }) as unknown as SupabaseClient['auth']
const signedIn = auth({ data: { session: { access_token: 't' } }, error: null })
const answers = (status: number, body: unknown) => vi.stubGlobal('fetch', async () => Response.json(body, { status }))

it('claims nothing when it cannot tell who is signed in', async () => {
  await expect(deleteAccount(auth({ data: { session: null }, error: new AuthRetryableFetchError('x', 0) }))).resolves.toBe('unknown')
})

it('passes on only what the server is sure of', async () => {
  answers(200, { deleted: true })
  await expect(deleteAccount(signedIn)).resolves.toBe('deleted')
  answers(502, { error: 'not_deleted' })
  await expect(deleteAccount(signedIn)).resolves.toBe('not_deleted')
  for (const [status, body] of [[502, { error: 'unknown' }], [500, { error: 'server_error' }], [200, {}], [504, 'x']] as const) {
    answers(status, body)
    await expect(deleteAccount(signedIn)).resolves.toBe('unknown')
  }
})

it('does not let a refusal now speak for an earlier try that may still go through', () => {
  expect(afterEarlier('unknown', 'not_deleted')).toBe('unknown')
  expect(afterEarlier('unknown', 'sign_in_again')).toBe('sign_in_again')
  expect(afterEarlier(null, 'not_deleted')).toBe('not_deleted')
})
