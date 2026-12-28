import { useCheckinDue } from '../lib/useCheckinDue.js'
import { Icon } from './Icon.js'

/** Says when making `dueDate` the next check-in would leave behind one they are part way through. A place is kept for its own day. */
export function PlaceLost({ dueDate }: { dueDate: string }) {
  const underway = useCheckinDue()
  if (!underway.isUnderway || underway.dueDate === dueDate) return null
  return (
    <p className="warning">
      <Icon name="warning" />
      <span>
        You're part way through a check-in. If you save this, your place and your answer about the last promise are lost. Everything else you did in it
        stays.
      </span>
    </p>
  )
}
