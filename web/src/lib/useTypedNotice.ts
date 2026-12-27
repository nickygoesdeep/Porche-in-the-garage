import { useEffect } from 'react'

/** Tells the screen around a form whether the form holds anything not saved yet. */
export function useTypedNotice(isTyped: boolean, onTyped: ((typed: boolean) => void) | undefined): void {
  useEffect(() => {
    onTyped?.(isTyped)
    return () => onTyped?.(false)
    // Only a change in the answer matters, not a new function to tell.
  }, [isTyped])
}
