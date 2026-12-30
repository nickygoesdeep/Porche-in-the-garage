import type { Checkin } from '../../../core/src/checkin.js'
import type { Promise_ } from '../../../core/src/promises.js'
import type { Dismissal, Rule } from '../../../core/src/review.js'
import type { Ledger } from '../../../core/src/types.js'
import type { AiSuggestion } from '../../../data/aiSuggestions.js'
import type { ImportBatch } from '../../../data/imports.js'
import type { Profile } from '../../../data/profile.js'

/** Everything loaded for one person. `loadedAt` is in milliseconds. */
export interface AppData {
  ledger: Ledger
  profile: Profile | null
  checkins: Checkin[]
  promises: Promise_[]
  rules: Rule[]
  imports: ImportBatch[]
  dismissed: Dismissal[]
  /** Those from connected AIs that the person has still to decide, oldest first. Null in a copy that had no room for them. */
  suggestions: AiSuggestion[] | null
  loadedAt: number
}

/**
 * The last loaded data, kept on this device so it can be read offline. It is private: there is only ever
 * one copy, it names whose it is, and it is deleted at sign-out or when anyone else signs in.
 */
const KEY = 'saved-copy'
/** Change this when the shape of the data changes, so an old copy is dropped instead of misread. */
const VERSION = 8
/** An AI can leave 5 MB of suggestions, which is all that a browser keeps for a site. Signing in and saving need room too. */
const MOST_SUGGESTED = 1_000_000

const record = (what: string, error: unknown) => console.warn(what, error instanceof Error ? error.name : 'unknown')

/** Who is signed in on this device, from Supabase's own stored session, even when it has expired. */
export function signedInUserId(): string | null {
  try {
    const key = Object.keys(localStorage).find((k) => /^sb-.+-auth-token$/.test(k))
    const id: unknown = key && JSON.parse(localStorage.getItem(key)!)?.user?.id
    return typeof id === 'string' ? id : null
  } catch (error) {
    record('could not read the stored session', error)
    return null
  }
}

/** This person's copy, or null. Anyone else's is deleted. */
export function readCopy(userId: string): AppData | null {
  try {
    const text = localStorage.getItem(KEY)
    if (text === null) return null
    const copy = JSON.parse(text)
    if (copy.version === VERSION && copy.userId === userId) return copy.data
  } catch (error) {
    record('could not read the saved copy', error)
  }
  clearCopy()
  return null
}

/** Replaces the copy, unless this person has signed out since the data was asked for. */
export function writeCopy(userId: string, data: AppData): void {
  if (signedInUserId() !== userId) return
  const keep = (kept: AppData) => localStorage.setItem(KEY, JSON.stringify({ version: VERSION, userId, data: kept }))
  const without = { ...data, suggestions: null }
  try {
    if (JSON.stringify(data.suggestions).length > MOST_SUGGESTED) return keep(without)
    try {
      return keep(data)
    } catch (error) {
      if (!data.suggestions?.length) throw error
      record('no room to keep the suggestions', error)
    }
    keep(without)
  } catch (error) {
    // Full, or not allowed. An older copy would show older money, so none is kept.
    record('could not keep a copy', error)
    clearCopy()
  }
}

export function clearCopy(): void {
  try {
    localStorage.removeItem(KEY)
  } catch (error) {
    record('could not delete the saved copy', error)
  }
}
