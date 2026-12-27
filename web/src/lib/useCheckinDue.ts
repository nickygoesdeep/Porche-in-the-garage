import { useMemo } from 'react'
import { currentDue } from '../../../core/src/checkin.js'
import { dayOfWeek, formatDay } from '../../../core/src/dates.js'
import { useApp } from './app.js'
import { DAY_NAMES } from './dayNames.js'

/** The check-in to do now or next, and whether it was begun and left part way. */
export function useCheckinDue() {
  const { data, today } = useApp()
  const { profile, checkins } = data
  return useMemo(() => {
    const due = currentDue(profile?.checkinDay ?? 0, checkins, today)
    const isUnderway = checkins.some((c) => c.dueDate === due.dueDate && c.finishedAt === null && c.step !== null)
    return { ...due, isUnderway }
  }, [profile, checkins, today])
}

/** "Sunday, Jan 17" */
export const longDay = (date: string, today: string): string => `${DAY_NAMES[dayOfWeek(date)]}, ${formatDay(date, today)}`
