import type { Checkin } from '../../core/src/checkin.js'
import { todayIn } from '../../core/src/dates.js'
import { openPromise, overview, type Overview } from '../../core/src/overview.js'
import type { Promise_ } from '../../core/src/promises.js'
import type { Ledger } from '../../core/src/types.js'
import { LoadError, loadLedger } from '../../data/loadLedger.js'
import { loadCheckins, loadProfile, type Profile } from '../../data/profile.js'
import { loadPromises } from '../../data/promises.js'
import { ToolError, type Caller } from './tool.js'

export interface Books {
  ledger: Ledger
  profile: Profile
  /** The date where the person is. */
  today: string
}

/** Everything about their money. Never an empty ledger for someone who can't be seen: that is an error. */
export async function loadBooks({ db, now }: Caller): Promise<Books> {
  const [profile, ledger] = await Promise.all([loadProfile(db), loadLedger(db)])
  if (!profile) throw new ToolError("Setup isn't finished, so there is nothing to show yet. The person can finish it in the app.")
  return { ledger, profile, today: todayIn(profile.timezone, now) }
}

export interface WeekBooks extends Books {
  promises: Promise_[]
  checkins: Checkin[]
  overview: Overview
}

/** The same with promises and check-ins, and what Home shows. */
export async function loadWeek(caller: Caller): Promise<WeekBooks> {
  const [books, promises, checkins] = await Promise.all([loadBooks(caller), loadPromises(caller.db), loadCheckins(caller.db)])
  const { ledger, profile, today } = books
  return { ...books, promises, checkins, overview: overview(ledger, openPromise(promises, profile.checkinDay, checkins, today), today) }
}

/** The figures after something was saved. Null if they can't be loaded, because the save itself still went through. */
export async function loadAfter<T>(load: () => Promise<T>): Promise<T | null> {
  try {
    return await load()
  } catch (error) {
    console.error('mcp figures not loaded after a save', error instanceof LoadError ? error.code : error instanceof Error ? error.name : 'unknown')
    return null
  }
}
