/**
 * The keys of writes whose outcome isn't known yet, kept on this device so that closing the app doesn't
 * lose track of them. Each entry holds only a random key and whose it is, never anything about the money.
 * One entry per key, so two open tabs can't overwrite each other's.
 */
const PREFIX = 'unsettled:'

const record = (what: string, error: unknown) => console.warn(what, error instanceof Error ? error.name : 'unknown')

export function keepUnsettled(userId: string, key: string): void {
  try {
    localStorage.setItem(PREFIX + key, userId)
  } catch (error) {
    // The app still knows about it for as long as it stays open.
    record('could not note a save in progress', error)
  }
}

export function forgetUnsettled(key: string): void {
  try {
    localStorage.removeItem(PREFIX + key)
  } catch (error) {
    record('could not clear a finished save', error)
  }
}

const storedKeys = () => Object.keys(localStorage).filter((k) => k.startsWith(PREFIX))

/** This person's keys. Anyone else's are deleted. */
export function readUnsettled(userId: string): string[] {
  try {
    const keys = storedKeys()
    const mine = keys.filter((key) => localStorage.getItem(key) === userId)
    for (const key of keys) if (!mine.includes(key)) localStorage.removeItem(key)
    return mine.map((key) => key.slice(PREFIX.length))
  } catch (error) {
    record('could not read the saves in progress', error)
    return []
  }
}

export function clearUnsettled(): void {
  try {
    for (const key of storedKeys()) localStorage.removeItem(key)
  } catch (error) {
    record('could not clear the saves in progress', error)
  }
}
