import { useState } from 'react'
import { currentDue } from '../../../../core/src/checkin.js'
import { formatDay } from '../../../../core/src/dates.js'
import { loadCheckins, saveProfile, type Profile } from '../../../../data/profile.js'
import { finishCheckin } from '../../../../data/writes.js'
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
      <Form
        save={save}
        submit="Finish setup"
        onSubmit={() => void save.run(chooseDay, finish).then((saved) => saved && goTo('/'))}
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
