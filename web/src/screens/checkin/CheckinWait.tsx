import type { ReactNode } from 'react'
import { canStartEarly } from '../../../../core/src/checkin.js'
import { useApp } from '../../lib/app.js'
import { longDay, useCheckinDue } from '../../lib/useCheckinDue.js'
import { CheckinReminder } from '../../ui/CheckinReminder.js'
import { Title } from '../../ui/Title.js'
import { CheckinTop } from './CheckinTop.js'

/** There is no check-in to do yet: when the next one is, and doing it early. */
export function CheckinWait({ notice, onStart }: { notice: ReactNode; onStart: () => void }) {
  const { today } = useApp()
  const due = useCheckinDue()
  return (
    <>
      <CheckinTop notice={notice} />
      <Title>Your next check-in is {longDay(due.dueDate, today)}</Title>
      <p className="lead">It opens that day and stays open until you've done it.</p>
      {canStartEarly(due, today) && (
        <button type="button" className="button" onClick={onStart}>
          Do it now instead
        </button>
      )}
      <CheckinReminder />
    </>
  )
}
