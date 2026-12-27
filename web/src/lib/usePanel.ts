import { useEffect, useRef, useState } from 'react'

export interface PanelState<T extends string> {
  open: T | null
  show: (name: T | null) => void
  /** Props for the button that opens a panel, and closes it again. */
  opener: (name: T) => { id: string; 'aria-expanded': boolean; onClick: () => void }
}

const idOf = (name: string) => `open-${name}`

/** At most one open panel. When it closes, focus goes back to its button, or to the page title if that has gone. */
export function usePanel<T extends string>(): PanelState<T> {
  const [open, show] = useState<T | null>(null)
  const last = useRef<T | null>(null)
  useEffect(() => {
    const closed = last.current
    last.current = open
    if (open !== null || closed === null) return
    const button = document.getElementById(idOf(closed)) as HTMLButtonElement | null
    const target = button && !button.disabled ? button : document.querySelector('h1')
    target?.focus()
  }, [open])
  return {
    open,
    show,
    opener: (name) => ({ id: idOf(name), 'aria-expanded': open === name, onClick: () => show(open === name ? null : name) }),
  }
}
