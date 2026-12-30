import { useState } from 'react'
import { currentDue } from '../../../core/src/checkin.js'
import { changeProfile } from '../../../data/profile.js'
import { useApp } from '../lib/app.js'
import { longDay } from '../lib/useCheckinDue.js'
import { useSaid } from '../lib/useSaid.js'
import { useSave } from '../lib/useSave.js'
import { DayChoice } from './DayChoice.js'
import { Form } from './Form.js'
import { PlaceLost } from './PlaceLost.js'
import { Said } from './Said.js'

/** Changes the day of the week the check-in is on, saying first when that makes the next one. */
export function CheckinDay() {
  const { db, userId, data, today } = useApp()
  const saved = data.profile?.checkinDay ?? 0
  const save = useSave()
  const { said, say, clear } = useSaid()
  const [chosen, setChosen] = useState<typeof saved | null>(null)
  const day = chosen ?? saved
  const { dueDate, isOpen } = currentDue(day, data.checkins, today)
  return (
    <Form
      save={save}
      submit="Save day"
      quiet
      disabled={day === saved}
      onSubmit={() =>
        void save.run({ set: () => changeProfile(db, userId, { checkinDay: day }) }).then((ok) => {
          if (!ok) return clear()
          setChosen(null)
          say('Saved. If you use the calendar reminder, add it again so that it moves too.')
        })
      }
    >
      <div className="near">
        <DayChoice value={day} onChange={(value) => (setChosen(value), clear())} />
        <p aria-live="polite">{isOpen ? 'Your check-in is ready now.' : `Your next check-in is ${longDay(dueDate, today)}.`}</p>
      </div>
      <div aria-live="polite">
        <PlaceLost dueDate={dueDate} />
      </div>
      <Said said={said} />
    </Form>
  )
}
