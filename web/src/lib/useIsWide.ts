import { useSyncExternalStore } from 'react'

const query = '(min-width: 56.25em)'

const subscribe = (tell: () => void) => {
  const wide = window.matchMedia(query)
  wide.addEventListener('change', tell)
  return () => wide.removeEventListener('change', tell)
}

/** Whether the screen is wide enough for two columns. For when the order or a size differs, not for hiding things: css does that. */
export const useIsWide = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  )
