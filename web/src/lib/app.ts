import type { SupabaseClient } from '@supabase/supabase-js'
import { createContext, useContext } from 'react'
import type { AppData } from './savedCopy.js'
import type { StartSave } from './useSaveLock.js'

/** What every signed-in screen works with. */
export interface App {
  db: SupabaseClient
  userId: string
  data: AppData
  /** Today for this person, as `YYYY-MM-DD`. */
  today: string
  timezone: string
  /** The data may be out of date, or a save is still running, so nothing can be saved. */
  readOnly: boolean
  startSave: StartSave
  /** Loads everything again. Never throws. */
  refresh: () => Promise<void>
}

export const AppContext = createContext<App | null>(null)

export function useApp(): App {
  const app = useContext(AppContext)
  if (!app) throw new Error('This screen needs someone signed in')
  return app
}
