import { useApp } from '../../lib/app.js'
import { longDay, useCheckinDue } from '../../lib/useCheckinDue.js'
import { WaitingLink } from './WaitingLink.js'

/** The way into the check-in when it is open or begun, or the day of the next one. */
export function CheckinCard() {
  const { today } = useApp()
  const { dueDate, isOpen, isUnderway } = useCheckinDue()
  if (isUnderway) return <WaitingLink to="/check-in" title="Carry on with your check-in" />
  return (
    <WaitingLink to="/check-in" title={isOpen ? 'Your check-in is ready' : 'Next check-in'}>
      <span className="hint">{isOpen ? 'About 3 minutes' : longDay(dueDate, today)}</span>
    </WaitingLink>
  )
}
