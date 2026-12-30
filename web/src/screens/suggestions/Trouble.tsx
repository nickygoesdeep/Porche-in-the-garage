import { useApp } from '../../lib/app.js'
import type { Ended, Outcome } from '../../lib/useApprove.js'
import { linkTo } from '../../lib/useRoute.js'
import { Problem } from '../../ui/Problem.js'

export interface WhatWentWrong extends Ended {
  /** The suggestion or group that was pressed. */
  at: string
  outcome: Exclude<Outcome, 'saved'>
  /** The suggestions that were pressed. `done` is how many of them went through before it stopped. */
  ids: string[]
  verb: 'saved' | 'declined'
}

/** Why the one it stopped at didn't go through. It names no amounts: what was saved before may have had others. */
function whyNot({ outcome, reason, done, verb }: WhatWentWrong): string {
  const isDeclining = verb === 'declined'
  const it = done > 0 ? 'The next one' : 'That'
  switch (outcome) {
    case 'changed': return 'Your figures have changed. Look again, then approve.'
    case 'already': return isDeclining ? `${it} was already approved, so it couldn't be declined.` : `${it} was already approved.`
    case 'decided': return `${it} was already decided, here or on another device.`
    case 'unanswered': return `We got no answer${done > 0 ? ' about the next one' : ''}, and it isn't ${verb} so far. Look again before trying again.`
    case 'unknown': return `We couldn't check whether that was ${verb}. Load again to see.`
    case 'failed':
      // The usual words say that nothing was saved, which is untrue after the first.
      if (reason?.code === 'cancelled' && done > 0) return "The next one didn't get through."
      if (isDeclining) return "That wasn't declined. Try again."
      return reason?.message ?? "That couldn't be saved. Try again."
  }
}

interface Props {
  wrong: WhatWentWrong
  /** Whether any that were pressed are still on the page. */
  isAnyLeft: boolean
  onLoad: () => void
}

/** Why something wasn't approved or declined, and how far it got. */
export function Trouble({ wrong, isAnyLeft, onLoad }: Props) {
  const { refresh, writer } = useApp()
  const { outcome, done, ids, verb } = wrong
  const isUnknown = outcome === 'unknown'
  const isDecided = outcome === 'already' || outcome === 'decided'
  const rest = done === 0 || isUnknown || !isAnyLeft ? [] : ['The rest are still here.']
  const far = done === 0 ? [] : [`${done} of ${ids.length} ${verb}.`]
  const words = isDecided ? [...far, whyNot(wrong), ...rest] : [...far, ...rest, whyNot(wrong)]
  return (
    <>
      <Problem>{words.join(' ')}</Problem>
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
