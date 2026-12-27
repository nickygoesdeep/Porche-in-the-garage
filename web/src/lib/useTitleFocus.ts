import { useEffect, useRef } from 'react'

/** Moves focus to the page title, and the page to the top, when `place` changes. Not on first load. */
export function useTitleFocus(place: unknown): void {
  const last = useRef(place)
  useEffect(() => {
    if (last.current === place) return
    last.current = place
    window.scrollTo(0, 0)
    document.querySelector('h1')?.focus({ preventScroll: true })
  }, [place])
}

/** For a screen that arrives later than its address does. Beside it, this moves focus once its title is there. */
export function FocusTitle(): null {
  useEffect(() => {
    // Only if focus is still nowhere, so that it is never taken from something else.
    if (document.activeElement === document.body) document.querySelector('h1')?.focus({ preventScroll: true })
  }, [])
  return null
}
