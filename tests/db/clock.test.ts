import { expect, it } from 'vitest'
import { createDb } from './harness.js'
it('moves the clock for a function that already ran', async () => {
  const db = await createDb()
  await db.owner(`create function public.when_is_it() returns timestamptz language plpgsql as $$ declare t timestamptz; begin select now() into t; return t; end $$`)
  const now = async () => {
    const [row] = (await db.owner('select public.when_is_it() as t')) as { t: Date }[]
    return new Date(row!.t).getTime()
  }
  await now()
  await db.setAhead(30 * 86_400_000)
  expect((await now()) - Date.now()).toBeGreaterThan(29 * 86_400_000)
  await db.setAhead(0)
  expect(Math.abs((await now()) - Date.now())).toBeLessThan(60_000)
})
