import { useEffect } from 'react'

/** Runs when Back brings this page back just as it was left, perhaps still waiting for something that is over. */
export function usePageReturn(run: () => void): void {
  useEffect(() => {
    const show = (event: PageTransitionEvent) => {
      if (event.persisted) run()
    }
    window.addEventListener('pageshow', show)
    return () => window.removeEventListener('pageshow', show)
  }, [run])
}
