import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

/** A phone with a bad signal can leave a request hanging. After this it counts as failed. */
const TIMEOUT_MS = 20_000

/** Null until both values are set, so developing without them shows a message instead of a blank page. A site can't be built without them. */
export const supabase =
  url && key
    ? createClient(url, key, {
        // Google's answer comes back as a code that only this browser can use. With the other way, the address holds the session
        // itself: it stays in the history, and a link with someone else's in it would sign its reader in to their account.
        auth: { flowType: 'pkce' },
        global: {
          fetch: (input, init) => fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(TIMEOUT_MS) }),
        },
      })
    : null
