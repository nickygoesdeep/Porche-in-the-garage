import { currentDue } from '../../../core/src/checkin.js'
import { todayIn } from '../../../core/src/dates.js'
import { useApp } from '../lib/app.js'
import { clockIn, timezoneName } from '../lib/timezones.js'
import { longDay } from '../lib/useCheckinDue.js'
import { PlaceLost } from './PlaceLost.js'

/**
 * What another timezone would make today and the next check-in, said before it is chosen. `brief` is for
 * where that is only offered, among what is read out when it changes: it leaves out the time, which would change each minute.
 */
export function ThereNow({ timezone, brief = false }: { timezone: string; brief?: boolean }) {
  const { data, today } = useApp()
  const now = new Date()
  const there = todayIn(timezone, now)
  const { dueDate, isOpen } = currentDue(data.profile?.checkinDay ?? 0, data.checkins, there)
  return (
    <>
      <p>
        On {timezoneName(timezone)} time it's {longDay(there, today)}
        {!brief && `, ${clockIn(timezone, now)}`}.
        {!brief && there !== today && ' Today would become that day.'}
        {!brief && (isOpen ? ' Your check-in would be ready now.' : ` Your next check-in would be ${longDay(dueDate, there)}.`)}
      </p>
      <PlaceLost dueDate={dueDate} />
    </>
  )
}
