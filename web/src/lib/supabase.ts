import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

/** A phone with a bad signal can leave a request hanging. After this it counts as failed. */
const TIMEOUT_MS = 20_000

/** Null until both values are set, so a build without them shows a message instead of a blank page. */
export const supabase =
  url && key
    ? createClient(url, key, {
        global: {
          fetch: (input, init) => fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(TIMEOUT_MS) }),
        },
      })
    : null
