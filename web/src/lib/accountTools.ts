import type { SupabaseClient } from '@supabase/supabase-js'
import type { Writer } from './useWriter.js'

/** What the parts of Settings about the account itself work with. They must work without anyone's money loaded. */
export interface AccountTools {
  db: SupabaseClient
  today: string
  timezone: string
  isOffline: boolean
  writer: Writer
  /** After a save. Never throws. */
  refresh: () => Promise<void>
}
