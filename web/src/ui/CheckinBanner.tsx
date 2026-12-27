import { linkTo } from '../lib/useRoute.js'
import { useCheckinDue } from '../lib/useCheckinDue.js'
import { Icon } from './Icon.js'

/** The way back to a check-in that was left part way, such as to import a file. */
export function CheckinBanner() {
  const { isUnderway } = useCheckinDue()
  if (!isUnderway) return null
  return (
    <a {...linkTo('/check-in')} className="card to-check way-back">
      <Icon name="back" />
      <strong>Back to your check-in</strong>
    </a>
  )
}
