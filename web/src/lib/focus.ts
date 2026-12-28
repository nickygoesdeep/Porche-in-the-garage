import { useCallback, useEffect, useRef, useState } from 'react'

/** Moves focus here, or to the page title when this is gone or can't be used. */
export function focusOn(target: HTMLElement | null | undefined): void {
  const isUsable = target && !(target as HTMLButtonElement).disabled
  ;(isUsable ? target : document.querySelector('h1'))?.focus()
}

/** A button that goes away, or can't be pressed while something is saved, leaves focus nowhere. */
export const isFocusLost = (): boolean => document.activeElement === null || document.activeElement === document.body

export type FocusNext = (find?: () => HTMLElement | null | undefined) => void

/**
 * For after a change that took away whatever was pressed. Once the change is on screen and nothing is being saved,
 * focus goes to what `find` gives, or to the title, unless the person has already moved on themselves.
 */
export function useFocusNext(isSaving: boolean): FocusNext {
  const next = useRef<Parameters<FocusNext>[0] | null>(null)
  const [asked, setAsked] = useState(0)
  useEffect(() => {
    if (!next.current || isSaving) return
    const find = next.current
    next.current = null
    if (isFocusLost()) focusOn(find())
  }, [asked, isSaving])
  return useCallback((find = () => null) => {
    next.current = find
    setAsked((n) => n + 1)
  }, [])
}
