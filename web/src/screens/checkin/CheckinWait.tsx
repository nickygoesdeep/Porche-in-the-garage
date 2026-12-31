import { canStartEarly } from '../../../../core/src/checkin.js'
import { useApp } from '../../lib/app.js'
import { longDay, useCheckinDue } from '../../lib/useCheckinDue.js'
import { CheckinReminder } from '../../ui/CheckinReminder.js'
import { Notices } from '../../ui/Notices.js'
import { Title } from '../../ui/Title.js'
import { CheckinTop } from './CheckinTop.js'

/** There is no check-in to do yet: when the next one is, and doing it early. */
export function CheckinWait({ onStart }: { onStart: () => void }) {
  const { today } = useApp()
  const due = useCheckinDue()
  return (
    <>
      <CheckinTop />
      <Title>Your next check-in is {longDay(due.dueDate, today)}</Title>
      <p className="lead">It opens that day and stays open until you've done it.</p>
      <Notices />
      {canStartEarly(due, today) && (
        <div className="actions end">
          <button type="button" className="button" onClick={onStart}>
            Do it now instead
          </button>
        </div>
      )}
      <CheckinReminder />
    </>
  )
}
