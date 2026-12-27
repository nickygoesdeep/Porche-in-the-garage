import type { SupabaseClient } from '@supabase/supabase-js'
import type { Checkin } from '../core/src/checkin.js'
import { LoadError, readAll, requireAccess, toCheckin } from './loadLedger.js'
import { toWriteError, WriteError } from './writes.js'

/** `checkinDay` 0 is Sunday. `calendarId` is random, and only names the person's reminder in a calendar. */
export interface Profile {
  timezone: string
  checkinDay: 0 | 1 | 2 | 3 | 4 | 5 | 6
  calendarId: string
}

/** Null until the person has saved one. Access is checked last, because without it there also seems to be none. */
export async function loadProfile(db: SupabaseClient): Promise<Profile | null> {
  const { data, error } = await db.from('profiles').select('timezone,checkin_day,calendar_id').limit(1)
  if (error) throw new LoadError(error.code || 'network')
  if (!Array.isArray(data)) throw new LoadError('no_data')
  await requireAccess(db)
  const row = data[0]
  return row ? { timezone: row.timezone, checkinDay: row.checkin_day, calendarId: row.calendar_id } : null
}

export async function loadCheckins(db: SupabaseClient): Promise<Checkin[]> {
  const rows = await readAll(db, 'checkins', 'id,due_date,started_at,finished_at,finished_on,unassigned_at_finish,step,said')
  await requireAccess(db)
  return rows.map(toCheckin)
}

/** Saves the timezone and check-in day, whether or not there was a profile. */
export async function saveProfile(db: SupabaseClient, userId: string, p: Omit<Profile, 'calendarId'>): Promise<void> {
  const row = { timezone: p.timezone, checkin_day: p.checkinDay }
  const change = () => db.from('profiles').update(row).eq('user_id', userId).select('user_id')
  const changed = await change()
  if (changed.error) throw toWriteError(changed.error)
  if (changed.data.length > 0) return
  const added = await db.from('profiles').insert(row).select('user_id')
  if (!added.error) return
  const refused = toWriteError(added.error)
  // Another device, or an earlier try whose reply was lost, added it in between.
  if (refused.code !== 'duplicate') throw refused
  const again = await change()
  if (again.error) throw toWriteError(again.error)
}

/** Changes one of these and leaves the other, which may have been changed on another device. Only once there is a profile. */
export async function changeProfile(db: SupabaseClient, userId: string, change: Partial<Omit<Profile, 'calendarId'>>): Promise<void> {
  const row = { ...(change.timezone !== undefined && { timezone: change.timezone }), ...(change.checkinDay !== undefined && { checkin_day: change.checkinDay }) }
  const { data, error } = await db.from('profiles').update(row).eq('user_id', userId).select('user_id')
  if (error) throw toWriteError(error)
  if (data.length === 0) throw new WriteError('not_found')
}
