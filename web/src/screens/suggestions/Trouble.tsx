import { useApp } from '../../lib/app.js'
import type { Outcome } from '../../lib/useApprove.js'
import type { Save } from '../../lib/useSave.js'
import { Problem } from '../../ui/Problem.js'

export interface WhatWentWrong {
  /** The suggestion or group that was pressed. */
  at: string
  outcome: Exclude<Outcome, 'saved'>
  /** How many went through before it stopped, of how many. */
  done: number
  of: number
  verb: 'saved' | 'declined'
}

const WORDS: Partial<Record<Outcome, string>> = {
  changed: 'Your figures have changed. Look again, then approve.',
  decided: 'That was already decided, here or on another device.',
  unknown: "We couldn't check whether that was saved. Load again to see.",
}

/** Why something wasn't approved or declined, and how far it got. */
export function Trouble({ wrong: { outcome, done, of, verb }, save, onLoad }: { wrong: WhatWentWrong; save: Save; onLoad: () => void }) {
  const { refresh, writer } = useApp()
  const isUnknown = outcome === 'unknown'
  // Once some of them went through, why the next didn't is on its own card, in the figures there are now.
  const why = WORDS[outcome] ?? (done > 0 ? '' : verb === 'declined' ? "That wasn't declined. Try again." : (save.error ?? "That couldn't be saved. Try again."))
  const far = done === 0 ? '' : `${done} of ${of} ${verb}.${isUnknown ? '' : ' The rest are still here.'}`
  return (
    <>
      <Problem>{[far, why].filter(Boolean).join(' ')}</Problem>
      {isUnknown && (
        <button className="button outline" disabled={writer.saving} onClick={() => void refresh().then(onLoad)}>
          Load again
        </button>
      )}
    </>
  )
}
