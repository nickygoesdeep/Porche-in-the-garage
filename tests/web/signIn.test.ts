import { createClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { continueWithGoogle } from '../../web/src/lib/signIn.js'

describe('continuing with Google', () => {
  // Through the real library, because what matters is the address the browser is sent to.
  it('always asks which account to use, and comes back to the page it left', async () => {
    const { auth } = createClient('https://project.example.test', 'sb_publishable_invented', { auth: { flowType: 'pkce', persistSession: false } })
    const start = auth.signInWithOAuth.bind(auth)
    let address = ''
    const signInWithOAuth = vi.fn(async (request: Parameters<typeof start>[0]) => {
      const answer = await start({ ...request, options: { ...request.options, skipBrowserRedirect: true } })
      address = answer.data.url ?? ''
      return answer
    })
    await expect(continueWithGoogle({ signInWithOAuth }, 'https://app.example.test/settings/delete-account')).resolves.toBeNull()
    const asked = new URL(address).searchParams
    expect(asked.get('prompt')).toBe('select_account')
    expect(asked.get('provider')).toBe('google')
    expect(asked.get('redirect_to')).toBe('https://app.example.test/settings/delete-account')
  })
})
