import { useEffect, useRef } from 'react'

/** Whether this is still on screen, for something that finishes after the person may have gone elsewhere. */
export function useIsHere(): () => boolean {
  const here = useRef(false)
  useEffect(() => {
    here.current = true
    return () => void (here.current = false)
  }, [])
  return () => here.current
}
