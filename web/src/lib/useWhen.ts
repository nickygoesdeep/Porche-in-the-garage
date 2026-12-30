import { formatDay, todayIn } from '../../../core/src/dates.js'
import { useApp } from './app.js'

/** Says a moment as the person's own day and time: "Dec 29, 2:10 PM". */
export function useWhen(): (at: string) => string {
  const { today, timezone } = useApp()
  return (at) => {
    const time = new Date(at)
    return `${formatDay(todayIn(timezone, time), today)}, ${time.toLocaleTimeString('en-US', { timeZone: timezone, hour: 'numeric', minute: '2-digit' })}`
  }
}
