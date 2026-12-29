import { useApp } from '../../lib/app.js'
import type { Ended, Outcome } from '../../lib/useApprove.js'
import { linkTo } from '../../lib/useRoute.js'
import { Problem } from '../../ui/Problem.js'

export interface WhatWentWrong extends Ended {
  /** The suggestion or group that was pressed. */
  at: string
  outcome: Exclude<Outcome, 'saved'>
  /** How many were pressed. `done` is how many of them went through before it stopped. */
  of: number
  verb: 'saved' | 'declined'
}

/** Why the one it stopped at didn't go through. It names no amounts: what was saved before may have had others. */
function whyNot({ outcome, reason, done, verb }: WhatWentWrong): string {
  const isDeclining = verb === 'declined'
  switch (outcome) {
    case 'changed': return 'Your figures have changed. Look again, then approve.'
    case 'already': return isDeclining ? "That was already approved, so it couldn't be declined." : 'That was already approved, so nothing was saved just now.'
    case 'decided': return 'That was already decided, here or on another device.'
    case 'unknown': return `We couldn't check whether that was ${verb}. Load again to see.`
    case 'failed':
      // The usual words say that nothing was saved, which is untrue after the first.
      if (reason?.code === 'cancelled' && done > 0) return "The next one didn't get through."
      if (isDeclining) return "That wasn't declined. Try again."
      return reason?.message ?? "That couldn't be saved. Try again."
  }
}

/** Why something wasn't approved or declined, and how far it got. */
export function Trouble({ wrong, onLoad }: { wrong: WhatWentWrong; onLoad: () => void }) {
  const { refresh, writer } = useApp()
  const { outcome, done, of, verb } = wrong
  const isUnknown = outcome === 'unknown'
  const far = done === 0 ? '' : `${done} of ${of} ${verb}.${isUnknown ? '' : ' The rest are still here.'} `
  return (
    <>
      <Problem>{far + whyNot(wrong)}</Problem>
      {outcome === 'already' && (
        <a {...linkTo('/settings/ai-log')} className="button text start-line">
          See what was saved
        </a>
      )}
      {isUnknown && (
        <button className="button outline" disabled={writer.saving} onClick={() => void refresh().then(onLoad)}>
          Load again
        </button>
      )}
    </>
  )
}
