import { afterEach, expect, it, vi } from 'vitest'
import { signInReturn, withoutSignIn } from '../../web/src/lib/signInReturn.js'

const SITE = 'https://app.example.test'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it.each([
  ['/?code=1', '/'],
  ['/#access_token=a&refresh_token=b&expires_in=3600&token_type=bearer', '/'],
  ['/?error=access_denied&error_code=403&error_description=No#error=access_denied&sb=', '/'],
  ['/oauth/consent?authorization_id=abc&code=1', '/oauth/consent?authorization_id=abc'],
  ['/settings/delete-account?code=1#part', '/settings/delete-account#part'],
])('takes what a sign-in left out of %s, and nothing else', (address, clean) => {
  expect(withoutSignIn(SITE + address)).toBe(SITE + clean)
})

it.each(['/', '/oauth/consent?authorization_id=abc', '/jobs#part'])('leaves %s alone', (address) => {
  expect(withoutSignIn(SITE + address)).toBeNull()
})

/** A page whose address changes as a real one's does. */
function page(address: string) {
  const location = { href: SITE + address }
  vi.stubGlobal('window', { location, history: { state: null, replaceState: (_state: unknown, _title: string, to: string) => (location.href = to) } })
  return location
}

it('gives everyone who asks the same answer, though the address is cleaned at once', async () => {
  const location = page('/settings/delete-account?code=1')
  const auth = { initialize: async () => ({ error: null }) }
  const answers = await Promise.all([signInReturn(auth), signInReturn(auth)])
  expect(location.href).toBe(`${SITE}/settings/delete-account`)
  answers.push(await signInReturn(auth))
  for (const answer of answers) expect(answer).toEqual({ message: '', path: '/settings/delete-account' })
})

it('has nothing to say about a page nobody came back to', async () => {
  page('/')
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  await expect(signInReturn({ initialize: async () => ({ error: null }) })).resolves.toBeNull()
  // Such as no connection, when a stored session needs renewing.
  await expect(signInReturn({ initialize: async () => ({ error: new Error('x') as never }) })).resolves.toBeNull()
})
