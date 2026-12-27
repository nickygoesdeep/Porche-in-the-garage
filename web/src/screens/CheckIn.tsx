import { useState, type ReactNode } from 'react'
import { coveredBy } from '../../../core/src/checkin.js'
import { useApp } from '../lib/app.js'
import { useCheckinDue } from '../lib/useCheckinDue.js'
import { FocusTitle, useTitleFocus } from '../lib/useTitleFocus.js'
import { CheckinDone } from './checkin/CheckinDone.js'
import { CheckinSteps } from './checkin/CheckinSteps.js'
import { CheckinWait } from './checkin/CheckinWait.js'

/**
 * The weekly check-in, on a screen of its own. It stays on the one it opened with until that is finished, here or on
 * another device, and then says how it ended.
 */
export function CheckIn({ notice }: { notice: ReactNode }) {
  const { checkins } = useApp().data
  const { dueDate, isOpen, isUnderway } = useCheckinDue()
  const [doing, setDoing] = useState<string | null>(null)
  const [isMine, setMine] = useState(false)
  // Its day may also come while the wait for it is on screen.
  if (doing === null && (isOpen || isUnderway)) setDoing(dueDate)

  const done = doing === null ? null : coveredBy(doing, checkins)
  const view = doing === null ? 'wait' : done ? 'done' : 'steps'
  useTitleFocus(view)
  return (
    <main className="page checkin">
      {view === 'wait' && <CheckinWait notice={notice} onStart={() => setDoing(dueDate)} />}
      {doing !== null && !done && <CheckinSteps key={doing} dueDate={doing} notice={notice} onFinished={() => setMine(true)} />}
      {done && <CheckinDone checkin={done} isMine={isMine} notice={notice} />}
      <FocusTitle />
    </main>
  )
}
