import { useCallback, useState } from 'react'
import { useApp } from './app.js'
import { useFocusNext, type FocusNext } from './focus.js'

/** Words about what was just done. The number is new each time, so that the same words are read out again. */
export interface SaidWords {
  id: number
  text: string
}

export interface SaidState {
  said: SaidWords | null
  /** Says it, and gives focus somewhere to be if what was pressed has gone: what `find` gives, or the title. */
  say: (text: string, find?: Parameters<FocusNext>[0]) => void
  /** Before the next change, so that old words never stand beside it. */
  clear: () => void
}

/** What a screen says after it saves something. Show it with `Said`, which has to be on screen all the time. */
export function useSaid(): SaidState {
  const focusNext = useFocusNext(useApp().writer.saving)
  const [said, setSaid] = useState<SaidWords | null>(null)
  const say = useCallback<SaidState['say']>(
    (text, find) => {
      setSaid((last) => ({ id: (last?.id ?? 0) + 1, text }))
      focusNext(find)
    },
    [focusNext],
  )
  return { said, say, clear: useCallback(() => setSaid(null), []) }
}
