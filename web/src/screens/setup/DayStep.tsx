import { useState } from 'react'
import { currentDue } from '../../../../core/src/checkin.js'
import { formatDay } from '../../../../core/src/dates.js'
import { loadCheckins, saveProfile, type Profile } from '../../../../data/profile.js'
import { finishCheckin } from '../../../../data/writes.js'
import { useApp } from '../../lib/app.js'
import { DAY_NAMES } from '../../lib/dayNames.js'
import { timezoneName } from '../../lib/timezones.js'
import { goOn, routeNow } from '../../lib/useRoute.js'
import { useSave } from '../../lib/useSave.js'
import { DayChoice } from '../../ui/DayChoice.js'
import { Form } from '../../ui/Form.js'
import { Notices } from '../../ui/Notices.js'
import { Title } from '../../ui/Title.js'
import type { StepProps } from '../Setup.js'

/**
 * Setup counts as a finished check-in on the day it is done, which is what makes the first real one at
 * least four days away. It is also how the app knows setup is over.
 */
export function DayStep({ onBack }: StepProps) {
  const { db, userId, data, today, timezone } = useApp()
  const save = useSave()
  const [day, setDay] = useState<Profile['checkinDay']>(data.profile?.checkinDay ?? 0)
  const asIfDone = { id: '', dueDate: today, startedAt: null, finishedAt: today, finishedOn: today, unassignedAtFinish: 0, step: null, said: null }
  const { dueDate } = currentDue(day, [asIfDone], today)

  const chooseDay = { set: () => saveProfile(db, userId, { timezone, checkinDay: day }) }
  async function finish(key: string) {
    // It may have been finished on another device since this one last loaded.
    if ((await loadCheckins(db)).some((c) => c.finishedAt !== null)) return
    await finishCheckin(db, { dueDate: today, finishedOn: today, settled: null, next: null, key })
  }

  return (
    <>
      <Title>Pick your check-in day</Title>
      <p className="lead">Once a week you look over your money and give what's new a job. It takes about three minutes.</p>
      <Notices />
      <Form
        save={save}
        submit="Finish setup"
        end
        onSubmit={() => {
          const from = routeNow()
          void save.run(chooseDay, finish).then((saved) => saved && goOn(from, '/'))
        }}
        actions={
          <button type="button" className="button text" onClick={onBack}>
            Back
          </button>
        }
      >
        <div className="card">
          <DayChoice value={day} onChange={setDay} />
          <p aria-live="polite">
            Your first check-in is {DAY_NAMES[day]}, {formatDay(dueDate, today)}.
          </p>
          <p className="hint">Your days follow {timezoneName(timezone)} time. You can change that in Settings.</p>
        </div>
      </Form>
    </>
  )
}
