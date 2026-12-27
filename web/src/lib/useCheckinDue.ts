import { useMemo } from 'react'
import { currentDue, isUnderway } from '../../../core/src/checkin.js'
import { dayOfWeek, formatDay } from '../../../core/src/dates.js'
import { useApp } from './app.js'
import { DAY_NAMES } from './dayNames.js'

/** The check-in to do now or next, and whether it was begun and left part way, on any device or on this one a moment ago. */
export function useCheckinDue() {
  const { data, today, place } = useApp()
  const { profile, checkins } = data
  const { left } = place
  return useMemo(() => {
    const due = currentDue(profile?.checkinDay ?? 0, checkins, today)
    return { ...due, isUnderway: isUnderway(due.dueDate, checkins) || left?.dueDate === due.dueDate }
  }, [profile, checkins, today, left])
}

/** "Sunday, Jan 17" */
export const longDay = (date: string, today: string): string => `${DAY_NAMES[dayOfWeek(date)]}, ${formatDay(date, today)}`
