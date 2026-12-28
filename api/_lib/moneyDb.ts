import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { ConfigError, env, supabaseUrl } from './auth.js'

const TIMEOUT_MS = 10_000

/**
 * The database as this AI may see it: its own token goes with every request, so the database's access rules decide.
 * The publishable key only names the project. A secret key would pass every rule, so nothing but a publishable one is taken.
 */
export function moneyDb(token: string, ask: typeof fetch = fetch): SupabaseClient {
  const key = env('SUPABASE_PUBLISHABLE_KEY')
  if (!/^sb_publishable_[\w-]+$/.test(key) || key.includes('sb_secret_')) throw new ConfigError('SUPABASE_PUBLISHABLE_KEY must be a publishable key')
  return createClient(supabaseUrl(), key, {
    // With a token given, there is no session to keep or refresh.
    accessToken: async () => token,
    global: { fetch: (input, init) => ask(input, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) }) },
  })
}
