import { useEffect, useState, type ReactNode } from 'react'
import { coveredBy } from '../../../core/src/checkin.js'
import type { Cents } from '../../../core/src/types.js'
import { useApp } from '../lib/app.js'
import { useCheckinDue } from '../lib/useCheckinDue.js'
import type { Kept } from '../lib/useKeptHere.js'
import { FocusTitle, useTitleFocus } from '../lib/useTitleFocus.js'
import { CheckinDone } from './checkin/CheckinDone.js'
import { CheckinSteps } from './checkin/CheckinSteps.js'
import { CheckinWait } from './checkin/CheckinWait.js'

/** The balances the person said match their bank in one check-in, by account. */
export interface Ticks {
  dueDate: string
  matched: Record<string, Cents>
}

/**
 * The weekly check-in, on a screen of its own. It stays on the one it opened with until that is finished, here or on
 * another device, and then says how it ended.
 */
export function CheckIn({ notice, ticks: [ticks, keepTicks] }: { notice: ReactNode; ticks: Kept<Ticks> }) {
  const { checkins } = useApp().data
  const { dueDate, isOpen, isUnderway } = useCheckinDue()
  const [doing, setDoing] = useState<string | null>(null)
  const [isMine, setMine] = useState(false)
  // Its day may also come while the wait for it is on screen.
  if (doing === null && (isOpen || isUnderway)) setDoing(dueDate)

  const done = doing === null ? null : coveredBy(doing, checkins)
  const isDone = done !== null
  useEffect(() => {
    if (isDone) keepTicks(() => null)
  }, [isDone, keepTicks])
  const view = doing === null ? 'wait' : done ? 'done' : 'steps'
  useTitleFocus(view)
  // The app can be left open on a finished check-in until the next one is due.
  const onNext = isOpen && dueDate !== doing ? () => (setMine(false), setDoing(dueDate)) : null
  return (
    <main className="page checkin">
      {view === 'wait' && <CheckinWait notice={notice} onStart={() => setDoing(dueDate)} />}
      {doing !== null && !done && (
        <CheckinSteps
          key={doing}
          dueDate={doing}
          notice={notice}
          matched={ticks?.dueDate === doing ? ticks.matched : {}}
          onMatched={(matched) => keepTicks(() => ({ dueDate: doing, matched }))}
          onFinished={() => setMine(true)}
        />
      )}
      {done && <CheckinDone checkin={done} isMine={isMine} notice={notice} onNext={onNext} />}
      <FocusTitle />
    </main>
  )
}
