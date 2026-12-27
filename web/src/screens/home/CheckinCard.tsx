import { currentDue } from '../../../../core/src/checkin.js'
import { dayOfWeek, formatDay } from '../../../../core/src/dates.js'
import { useApp } from '../../lib/app.js'
import { DAY_NAMES } from '../../lib/dayNames.js'
import { linkTo } from '../../lib/useRoute.js'
import { Icon } from '../../ui/Icon.js'

/** The way into the check-in when it is open, or the day of the next one. */
export function CheckinCard() {
  const { data, today } = useApp()
  const { dueDate, isOpen } = currentDue(data.profile?.checkinDay ?? 0, data.checkins, today)
  if (isOpen) {
    return (
      <a {...linkTo('/check-in')} className="button start">
        <span>Start your check-in</span>
        <span className="minutes">
          3 min <Icon name="next" />
        </span>
      </a>
    )
  }
  return (
    <p className="card row">
      <span>Next check-in</span>
      <strong>
        {DAY_NAMES[dayOfWeek(dueDate)]}, {formatDay(dueDate, today)}
      </strong>
    </p>
  )
}
