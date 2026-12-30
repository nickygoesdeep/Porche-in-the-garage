import { useCheckinDue } from '../lib/useCheckinDue.js'
import { BackLink } from './BackLink.js'

/** The way back to a check-in that was left part way, such as to import a file. */
export function CheckinBanner() {
  const { isUnderway } = useCheckinDue()
  if (!isUnderway) return null
  return <BackLink to="/check-in">Back to your check-in</BackLink>
}
