import { useMemo, useState } from 'react'
import { useApp } from '../lib/app.js'
import { useFocusNext } from '../lib/focus.js'
import { keepTimezone, readKeptTimezone } from '../lib/keptTimezone.js'
import { timezoneNews } from '../lib/saveNews.js'
import { isSameClock, timezoneName } from '../lib/timezones.js'
import { useTimezoneSave } from '../lib/useTimezoneSave.js'
import { SaveError } from './Form.js'
import { Icon } from './Icon.js'
import { ThereNow } from './ThereNow.js'

/** Offers this device's timezone when it isn't the one their days follow. Asked once for each place, and nothing changes until they say. */
export function TimezoneNotice() {
  const { userId, timezone, readOnly, writer } = useApp()
  const { device, save, change } = useTimezoneSave()
  const focusNext = useFocusNext(writer.saving)
  const [kept, setKept] = useState(() => readKeptTimezone(userId))
  const isElsewhere = useMemo(() => !isSameClock(device, timezone, new Date()), [device, timezone])
  if (!isElsewhere || kept === device) return null

  const keep = () => {
    keepTimezone(userId, device)
    setKept(device)
    focusNext()
  }
  const use = () =>
    void change(device).then((saved) => {
      if (!saved) return
      writer.announce(timezoneNews(timezoneName(device)))
      focusNext()
    })
  return (
    <div className="notice">
      <Icon name="clock" />
      <div className="notice-words">
        <p>
          Your days here follow {timezoneName(timezone)} time, but this device is on {timezoneName(device)} time.
        </p>
        <ThereNow timezone={device} brief />
        <SaveError save={save} />
      </div>
      <button className="button outline" disabled={readOnly} onClick={use}>
        Use this device's timezone
      </button>
      <button className="button text" onClick={keep}>
        Keep {timezoneName(timezone)}
      </button>
    </div>
  )
}
