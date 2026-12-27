import { useCallback, useState } from 'react'
import { signedInUserId } from './savedCopy.js'

/**
 * Something half done that isn't saved yet, kept in this tab so that a reload or a visit elsewhere doesn't lose it. It can
 * hold what was typed, so it is private: each names whose it is, is deleted at sign-out or when anyone else signs in, and
 * goes with the tab.
 */
const PREFIX = 'kept:'
/** Change this when the shape of anything kept changes, so that an old one is dropped instead of misread. */
const VERSION = 1

const record = (what: string, error: unknown) => console.warn(what, error instanceof Error ? error.name : 'unknown')

function drop(name: string): void {
  try {
    sessionStorage.removeItem(PREFIX + name)
  } catch (error) {
    record('could not delete something kept in this tab', error)
  }
}

export function readKept<T>(userId: string, name: string): T | null {
  try {
    const text = sessionStorage.getItem(PREFIX + name)
    if (text === null) return null
    const kept = JSON.parse(text)
    if (kept.version === VERSION && kept.userId === userId) return kept.value
  } catch (error) {
    record('could not read something kept in this tab', error)
  }
  drop(name)
  return null
}

/** Null forgets it. Nothing is kept once this person has signed out, which can be while something they did was being saved. */
export function writeKept<T>(userId: string, name: string, value: T | null): void {
  if (signedInUserId() !== userId) return
  if (value === null) return drop(name)
  try {
    sessionStorage.setItem(PREFIX + name, JSON.stringify({ version: VERSION, userId, value }))
  } catch (error) {
    // It is still there until the tab is loaded again.
    record('could not keep something in this tab', error)
  }
}

/** Everything of anyone's. */
export function clearKept(): void {
  try {
    for (const key of Object.keys(sessionStorage).filter((k) => k.startsWith(PREFIX))) sessionStorage.removeItem(key)
  } catch (error) {
    record('could not clear what was kept in this tab', error)
  }
}

export type Kept<T> = [T | null, (change: (now: T | null) => T | null) => void]

/** Like state, and kept in this tab for this person. Use it where it outlives the screen that needs it. */
export function useKeptHere<T>(userId: string, name: string): Kept<T> {
  const [value, setValue] = useState<T | null>(() => readKept<T>(userId, name))
  const change = useCallback<Kept<T>[1]>(
    (to) =>
      setValue((now) => {
        const next = to(now)
        if (next !== now) writeKept(userId, name, next)
        return next
      }),
    [userId, name],
  )
  return [value, change]
}
