import { useState } from 'react'
import { useApp } from '../lib/app.js'
import { calendarFile } from '../lib/calendarFile.js'
import { DAY_NAMES } from '../lib/dayNames.js'
import { useCheckinDue } from '../lib/useCheckinDue.js'

/** A weekly reminder for the person's own calendar, as a file they open. */
export function CheckinReminder() {
  const { data } = useApp()
  const { dueDate } = useCheckinDue()
  const [isMade, setMade] = useState(false)
  const { profile } = data
  if (!profile) return null
  const { checkinDay, calendarId } = profile

  const download = () => {
    const text = calendarFile({ firstDay: dueDate, address: `${window.location.origin}/check-in`, id: calendarId, now: new Date() })
    const url = URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'check-in.ics'
    link.click()
    // Some browsers read it a moment after the press.
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
    setMade(true)
  }

  return (
    <div className="reminder">
      <button type="button" className="button outline" onClick={download}>
        Add a {DAY_NAMES[checkinDay]} reminder to your calendar
      </button>
      <p role="status" className="hint">
        {isMade && 'Open the file that was just downloaded to add it. It repeats every week, and has nothing about your money in it.'}
      </p>
    </div>
  )
}
