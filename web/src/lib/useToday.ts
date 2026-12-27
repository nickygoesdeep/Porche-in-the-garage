import { useEffect, useState } from 'react'
import { todayIn } from '../../../core/src/dates.js'

const MINUTE = 60_000

/** Today in this timezone, kept right while the app stays open or sleeps. `onNewDay` runs when it changes. */
export function useToday(timezone: string, onNewDay: () => void): string {
  const [now, setNow] = useState(() => new Date())
  const today = todayIn(timezone, now)

  useEffect(() => {
    const check = () => {
      const time = new Date()
      if (todayIn(timezone, time) === today) return
      setNow(time)
      onNewDay()
    }
    check()
    const timer = setInterval(check, MINUTE)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [timezone, today, onNewDay])

  return today
}
