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
