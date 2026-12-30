import { useMemo, useState } from 'react'
import { useApp } from '../lib/app.js'
import { clockIn, isSameClock, timezoneGroups, timezoneName } from '../lib/timezones.js'
import { longDay } from '../lib/useCheckinDue.js'
import { useSaid } from '../lib/useSaid.js'
import { useTimezoneSave } from '../lib/useTimezoneSave.js'
import { SelectField } from './fields.js'
import { Form } from './Form.js'
import { Said } from './Said.js'
import { ThereNow } from './ThereNow.js'

/** Which timezone the person's days follow, and changing it. It never changes by itself, wherever their device is. */
export function TimezoneForm() {
  const { today, timezone, readOnly } = useApp()
  const { device, save, change } = useTimezoneSave()
  const { said, say, clear } = useSaid()
  const [chosen, setChosen] = useState<string | null>(null)
  const groups = useMemo(() => timezoneGroups([timezone, device]), [timezone, device])
  const isElsewhere = useMemo(() => !isSameClock(device, timezone, new Date()), [device, timezone])
  const wanted = chosen ?? timezone
  const submit = (to: string) =>
    void change(to).then((saved) => {
      if (!saved) return clear()
      setChosen(null)
      say(`Your days now follow ${timezoneName(to)} time.`)
    })
  return (
    <>
      <p>
        Your days follow {timezoneName(timezone)} time, where it's {longDay(today, today)}, {clockIn(timezone, new Date())}.
      </p>
      {isElsewhere && (
        <div className="inset">
          <p>This device is on {timezoneName(device)} time.</p>
          {chosen === null && <ThereNow timezone={device} />}
          <button type="button" className="button outline" disabled={readOnly || save.busy} onClick={() => submit(device)}>
            Use this device's timezone
          </button>
        </div>
      )}
      <Form save={save} submit="Save timezone" quiet disabled={wanted === timezone} onSubmit={() => submit(wanted)}>
        <div className="near">
          <SelectField label="Timezone" value={wanted} onChange={(value) => (setChosen(value === timezone ? null : value), clear())}>
            {groups.map(({ region, timezones }) => (
              <optgroup key={region} label={region}>
                {timezones.map((t) => (
                  <option key={t} value={t}>
                    {timezoneName(t)}
                  </option>
                ))}
              </optgroup>
            ))}
          </SelectField>
          <p className="hint">This only changes when a new day starts for you, from now on. Dates you've already saved stay as they are.</p>
        </div>
        <div aria-live="polite">{chosen !== null && <ThereNow timezone={chosen} />}</div>
        <Said said={said} />
      </Form>
    </>
  )
}
