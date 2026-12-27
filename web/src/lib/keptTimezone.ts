import { signedInUserId } from './savedCopy.js'

/**
 * That someone was asked about this device's timezone and chose to keep their own, so that they aren't asked again. It holds
 * whose answer it is and which timezone it was about, and goes at sign-out or when anyone else signs in.
 */
const KEY = 'kept-timezone'

const record = (what: string, error: unknown) => console.warn(what, error instanceof Error ? error.name : 'unknown')

/** Does nothing once this person has signed out, which can be while the change they chose was being saved. */
export function keepTimezone(userId: string, device: string): void {
  if (signedInUserId() !== userId) return
  try {
    localStorage.setItem(KEY, JSON.stringify({ userId, device }))
  } catch (error) {
    // They are asked again next time.
    record('could not note an answer about the timezone', error)
  }
}

/** The device timezone this person was last asked about, or null. Anyone else's answer is deleted. */
export function readKeptTimezone(userId: string): string | null {
  try {
    const text = localStorage.getItem(KEY)
    if (text === null) return null
    const kept = JSON.parse(text)
    if (kept.userId === userId && typeof kept.device === 'string') return kept.device
  } catch (error) {
    record('could not read an answer about the timezone', error)
  }
  clearKeptTimezone()
  return null
}

export function clearKeptTimezone(): void {
  try {
    localStorage.removeItem(KEY)
  } catch (error) {
    record('could not delete an answer about the timezone', error)
  }
}
