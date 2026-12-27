import { useState } from 'react'
import { currentDue } from '../../../core/src/checkin.js'
import { saveProfile } from '../../../data/profile.js'
import { useApp } from '../lib/app.js'
import { longDay } from '../lib/useCheckinDue.js'
import { useSave } from '../lib/useSave.js'
import { DayChoice } from './DayChoice.js'
import { Form } from './Form.js'
import { Icon } from './Icon.js'

/** Changes the day of the week the check-in is on, saying first when that makes the next one. */
export function CheckinDay() {
  const { db, userId, data, today, timezone } = useApp()
  const saved = data.profile?.checkinDay ?? 0
  const save = useSave()
  const [chosen, setChosen] = useState<typeof saved | null>(null)
  const [isDone, setDone] = useState(false)
  const day = chosen ?? saved
  const { dueDate, isOpen } = currentDue(day, data.checkins, today)
  return (
    <Form
      save={save}
      submit="Save day"
      quiet
      disabled={day === saved}
      onSubmit={() =>
        void save.run({ set: () => saveProfile(db, userId, { timezone, checkinDay: day }) }).then((ok) => {
          if (ok) setChosen(null)
          setDone(ok)
        })
      }
    >
      <DayChoice value={day} onChange={(value) => (setChosen(value), setDone(false))} />
      <p aria-live="polite">{isOpen ? 'Your check-in is ready now.' : `Your next check-in is ${longDay(dueDate, today)}.`}</p>
      <p role="status" className="words good">
        {isDone && (
          <>
            <Icon name="check" />
            <span>Saved. If you use the calendar reminder, add it again so that it moves too.</span>
          </>
        )}
      </p>
    </Form>
  )
}
