import type { SupabaseClient } from '@supabase/supabase-js'
import { createContext, useContext } from 'react'
import type { Place } from '../../../data/checkins.js'
import type { AppData } from './savedCopy.js'
import type { Writer } from './useWriter.js'

/** What every signed-in screen works with. */
export interface App {
  db: SupabaseClient
  userId: string
  data: AppData
  /** Today for this person, as `YYYY-MM-DD`. */
  today: string
  timezone: string
  /** Set while the data is from an earlier load, so something just saved may not be in it. */
  stale: 'offline' | 'failed' | null
  /** The data may be out of date, or a save is running or not settled yet, so nothing can be saved. */
  readOnly: boolean
  writer: Writer
  /** Keeps where a check-in was left, as soon as that can be saved. Nothing waits for it. */
  keepPlace: (place: Place) => void
  /** Loads everything again. Never throws. */
  refresh: () => Promise<void>
}

export const AppContext = createContext<App | null>(null)

export function useApp(): App {
  const app = useContext(AppContext)
  if (!app) throw new Error('This screen needs someone signed in')
  return app
}
