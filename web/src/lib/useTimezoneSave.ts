import { changeProfile } from '../../../data/profile.js'
import { useApp } from './app.js'
import { keepTimezone } from './keptTimezone.js'
import { useDeviceTimezone } from './timezones.js'
import { useSave } from './useSave.js'

/** Changing the timezone. It only moves when a new day starts from now on: every date already stored stays as it is. */
export function useTimezoneSave() {
  const { db, userId } = useApp()
  const device = useDeviceTimezone()
  const save = useSave()
  async function change(timezone: string): Promise<boolean> {
    const isSaved = await save.run({ set: () => changeProfile(db, userId, { timezone }) })
    // They have just said which one they want, so this device's isn't offered as if they hadn't.
    if (isSaved) keepTimezone(userId, device)
    return isSaved
  }
  return { device, save, change }
}
