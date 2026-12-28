import type { BrowserContext } from '@playwright/test'
import { todayIn } from '../../core/src/dates.js'
import type { FakeBackend } from './fakeBackend.js'
import { test as base } from './fixtures.js'
import type { World } from './world.js'

/** The clock of the person, the database and sign-in, all together. Everything here starts on Sunday, Jan 3, 2027. */
export interface Clock {
  /** Makes it this moment everywhere, and enters what the world adds from now on that day. */
  to(moment: string, w?: World, zone?: string): Promise<void>
}
export const START = '2027-01-03T18:00:00Z'
export const DAY0 = '2027-01-03'

const setTo = async (backend: FakeBackend, context: BrowserContext, moment: string, zone = 'America/Chicago') => {
  const now = new Date(moment)
  await backend.setNow(now)
  await context.clock.setFixedTime(now)
  return todayIn(zone, now)
}

export const test = base.extend<{ clock: Clock }>({
  clock: async ({ backend, context }, use) => {
    await setTo(backend, context, START)
    await use({
      to: async (moment, w, zone) => {
        const day = await setTo(backend, context, moment, zone)
        if (w) w.today = day
      },
    })
    await backend.setNow(null)
  },
})
