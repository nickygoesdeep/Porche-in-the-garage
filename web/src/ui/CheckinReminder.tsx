import { useState } from 'react'
import { useApp } from '../lib/app.js'
import { calendarFile } from '../lib/calendarFile.js'
import { DAY_NAMES } from '../lib/dayNames.js'
import { download } from '../lib/download.js'
import { useCheckinDue } from '../lib/useCheckinDue.js'

/** A weekly reminder for the person's own calendar, as a file they open. */
export function CheckinReminder() {
  const { data } = useApp()
  const { dueDate } = useCheckinDue()
  const [isMade, setMade] = useState(false)
  const { profile } = data
  if (!profile) return null
  const { checkinDay, calendarId } = profile

  const makeFile = () => {
    const text = calendarFile({ firstDay: dueDate, address: `${window.location.origin}/check-in`, id: calendarId, now: new Date() })
    download('check-in.ics', 'text/calendar', text)
    setMade(true)
  }

  return (
    <div className="reminder">
      <button type="button" className="button outline" onClick={makeFile}>
        Add a {DAY_NAMES[checkinDay]} reminder to your calendar
      </button>
      <p role="status" className="hint">
        {isMade && 'Open the file that was just downloaded to add it. It repeats every week, and has nothing about your money in it.'}
      </p>
    </div>
  )
}
