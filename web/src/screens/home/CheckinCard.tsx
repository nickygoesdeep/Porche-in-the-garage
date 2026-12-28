import { useApp } from '../../lib/app.js'
import { longDay, useCheckinDue } from '../../lib/useCheckinDue.js'
import { linkTo } from '../../lib/useRoute.js'
import { Icon } from '../../ui/Icon.js'

/** The way into the check-in when it is open or begun, or the day of the next one. */
export function CheckinCard() {
  const { today } = useApp()
  const { dueDate, isOpen, isUnderway } = useCheckinDue()
  if (isOpen || isUnderway) {
    return (
      <a {...linkTo('/check-in')} className="button start">
        <span>{isUnderway ? 'Carry on with your check-in' : 'Start your check-in'}</span>
        <span className="minutes">
          {!isUnderway && '3 min'} <Icon name="next" />
        </span>
      </a>
    )
  }
  return (
    <a {...linkTo('/check-in')} className="card row next-check-in">
      <span>Next check-in</span>
      <strong>{longDay(dueDate, today)}</strong>
    </a>
  )
}
