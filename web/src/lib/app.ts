import type { SupabaseClient } from '@supabase/supabase-js'
import { createContext, useContext } from 'react'
import type { AppData } from './savedCopy.js'
import type { PlaceKeeper } from './usePlaceKeeper.js'
import type { Unanswered } from './useUnanswered.js'
import type { Writer } from './useWriter.js'

/** What every signed-in screen works with. */
export interface App {
  db: SupabaseClient
  userId: string
  data: AppData
  /** Today for this person, as `YYYY-MM-DD`. */
  today: string
  timezone: string
  /** They want the timezone they have, not this device's, so this one isn't offered again. */
  keepTimezone: (device: string) => void
  /** Set while the data is from an earlier load, so something just saved may not be in it. */
  stale: 'offline' | 'failed' | null
  /** The data may be out of date, or a save is running or not settled yet, so nothing can be saved. */
  readOnly: boolean
  writer: Writer
  place: PlaceKeeper
  unanswered: Unanswered
  unansweredUndos: Unanswered
  /** Loads everything again. Never throws. */
  refresh: () => Promise<void>
  /** Someone has finished setup once they have finished a check-in. */
  isSetUp: boolean
}

export const AppContext = createContext<App | null>(null)

export function useApp(): App {
  const app = useContext(AppContext)
  if (!app) throw new Error('This screen needs someone signed in')
  return app
}
