import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

/** Null until both values are set, so a build without them shows a message instead of a blank page. */
export const supabase = url && key ? createClient(url, key) : null
