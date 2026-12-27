import { useState } from 'react'
import { currentDue } from '../../../../core/src/checkin.js'
import { formatDay } from '../../../../core/src/dates.js'
import { saveProfile, type Profile } from '../../../../data/profile.js'
import { finishCheckin, WriteError } from '../../../../data/writes.js'
import { useApp } from '../../lib/app.js'
import { goTo } from '../../lib/useRoute.js'
import { useSave } from '../../lib/useSave.js'
import { RadioField } from '../../ui/fields.js'
import { Form } from '../../ui/Form.js'
import { Title } from '../../ui/Title.js'
import type { StepProps } from '../Setup.js'

type Day = Profile['checkinDay']
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const OPTIONS = DAYS.map((label, day) => ({ value: String(day), label }))

/**
 * Setup counts as a finished check-in on the day it is done, which is what makes the first real one at
 * least four days away. It is also how the app knows setup is over.
 */
export function DayStep({ onBack }: StepProps) {
  const { db, userId, data, today, timezone } = useApp()
  const save = useSave()
  const [day, setDay] = useState<Day>(data.profile?.checkinDay ?? 0)
  const asIfDone = { id: '', dueDate: today, startedAt: null, finishedAt: today, finishedOn: today, unassignedAtFinish: 0 }
  const { dueDate } = currentDue(day, [asIfDone], today)

  async function finish() {
    await saveProfile(db, userId, { timezone, checkinDay: day })
    try {
      await finishCheckin(db, { dueDate: today, finishedOn: today, settled: null, next: null, key: 'setup' })
    } catch (error) {
      // The key is the same everywhere, so this means setup was already finished on another day or device.
      if (!(error instanceof WriteError && error.code === 'key_reused')) throw error
      console.warn('setup was already finished')
    }
    goTo('/')
  }

  return (
    <>
      <Title>Pick your check-in day</Title>
      <p className="lead">Once a week you look over your money and give what's new a job. It takes about three minutes.</p>
      <Form
        save={save}
        submit="Finish setup"
        onSubmit={() => void save.run(finish)}
        actions={
          <button type="button" className="button text" onClick={onBack}>
            Back
          </button>
        }
      >
        <div className="card days">
          <RadioField legend="Check-in day" hideLegend options={OPTIONS} value={String(day)} onChange={(value) => setDay(Number(value) as Day)} />
        </div>
        <p aria-live="polite">
          Your first check-in is {DAYS[day]}, {formatDay(dueDate, today)}.
        </p>
      </Form>
    </>
  )
}
