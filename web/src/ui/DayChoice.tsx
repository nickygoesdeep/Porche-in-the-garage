import type { Profile } from '../../../data/profile.js'
import { DAY_NAMES } from '../lib/dayNames.js'
import { RadioField } from './fields.js'

type Day = Profile['checkinDay']
const OPTIONS = DAY_NAMES.map((label, day) => ({ value: String(day), label }))

/** Which day of the week the check-in is on. */
export const DayChoice = ({ value, onChange }: { value: Day; onChange: (day: Day) => void }) => (
  <div className="card days">
    <RadioField legend="Check-in day" hideLegend options={OPTIONS} value={String(value)} onChange={(day) => onChange(Number(day) as Day)} />
  </div>
)
