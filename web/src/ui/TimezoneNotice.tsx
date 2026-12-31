import { currentDue } from '../../../core/src/checkin.js'
import { todayIn } from '../../../core/src/dates.js'
import { useApp } from '../lib/app.js'
import { useFocusNext } from '../lib/focus.js'
import { timezoneNews } from '../lib/saveNews.js'
import { timezoneName } from '../lib/timezones.js'
import { longDay } from '../lib/useCheckinDue.js'
import { useTimezoneSave } from '../lib/useTimezoneSave.js'
import { SaveError } from './Form.js'
import { Notice } from './Notice.js'
import { PlaceLost } from './PlaceLost.js'

/** Without the time there, since this is read out again when it changes. */
export function TimezoneWords({ device }: { device: string }) {
  const { data, timezone, today } = useApp()
  const there = todayIn(device, new Date())
  const { dueDate } = currentDue(data.profile?.checkinDay ?? 0, data.checkins, there)
  const name = timezoneName(device)
  return (
    <>
      <p>
        Your days here follow {timezoneName(timezone)} time, but this device is on {name} time. On {name} time it's {longDay(there, today)}.
      </p>
      <PlaceLost dueDate={dueDate} />
    </>
  )
}

/** Offers this device's timezone when it isn't the one their days follow. Asked once for each place, and nothing changes until they say. */
export function TimezoneNotice({ isAsked }: { isAsked: boolean }) {
  const { timezone, readOnly, writer, keepTimezone } = useApp()
  const { device, save, change } = useTimezoneSave()
  // Here even when nothing is asked, so that focus is looked after once the notice has gone.
  const focusNext = useFocusNext(writer.saving)
  if (!isAsked) return null

  const keep = () => {
    keepTimezone(device)
    focusNext()
  }
  const use = () =>
    void change(device).then((saved) => {
      if (!saved) return
      writer.announce(timezoneNews(timezoneName(device)))
      focusNext()
    })
  return (
    <Notice
      icon="clock"
      actions={
        <>
          <button className="button text" disabled={readOnly} onClick={use}>
            Use this device's timezone
          </button>
          <button className="button text" onClick={keep}>
            Keep {timezoneName(timezone)}
          </button>
        </>
      }
    >
      <div className="notice-words">
        <TimezoneWords device={device} />
        <SaveError save={save} />
      </div>
    </Notice>
  )
}
