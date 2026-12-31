import { readFileSync } from 'node:fs'
import type { Locator, Page } from '@playwright/test'
import { dayOfWeek, addDays, formatDay, todayIn } from '../../core/src/dates.js'
import type { Cents } from '../../core/src/types.js'
import { loadCheckins, saveProfile } from '../../data/profile.js'
import { loadPromises } from '../../data/promises.js'
import { loadMark, saveCheckinPlace, type Place } from '../../data/checkins.js'
import { addTxns, finishCheckin, giveJobs, saveTransfer, updateJob, type FinishCheckin } from '../../data/writes.js'
import { DAY0, test, type Clock } from './clock.js'
import { faults, faultsAtEveryWidth, filled, panelWidths, setTextSize } from './faults.js'
import { expect, heading, notices, signIn, spoken, type Network } from './fixtures.js'
import { usd, World, type Where } from './world.js'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const TITLES = {
  catchUp: 'Catch up with your bank', confirm: 'Things to check', cover: 'Cover overspending', assign: 'Give your money jobs',
  review: 'How did your promise go?', promise: "This week's promise", done: 'Your check-in is done',
}

/** $1,000 in checking, which Dining and Rent hold all of, before any check-in. */
async function begin(where: Where, over: { card?: boolean } = {}): Promise<World> {
  const w = new World(where)
  w.today = DAY0
  await w.account('Everyday', 'checking', usd(1000))
  if (over.card) await w.account('Visa', 'card', usd(-2000), usd(2000))
  await w.job('Dining', 'spending', {}, usd(400))
  await w.job('Rent', 'bill', {}, usd(600))
  await saveProfile(w.db, where.person.sub, { timezone: 'America/Chicago', checkinDay: 0 })
  return w
}

const DINING_80 = (w: World): FinishCheckin['next'] => ({ kind: 'limit', targetId: w.jobs.Dining!, amount: usd(80), text: 'Dining under $80', payTold: null })
/** A check-in finished on another device, with a promise for the week. */
const finish = (w: World, over: Partial<FinishCheckin> = {}) =>
  finishCheckin(w.db, { dueDate: w.today, finishedOn: w.today, settled: null, next: null, key: crypto.randomUUID(), ...over })
/** Someone whose last check-in was on Sunday, Jan 3, so that the next is on Jan 10, with this promise if any. */
async function promised(where: Where, next: ((w: World) => FinishCheckin['next']) | null, over: { card?: boolean } = {}): Promise<World> {
  const w = await begin(where, over)
  await finish(w, { next: next?.(w) ?? null })
  return w
}
const world = (where: Where, over?: { card?: boolean }) => promised(where, null, over)
const spend = (w: World, dollars: number, account?: string) => w.spend('Dining', usd(dollars), account)

const openCheckin = async (page: Page) => {
  await page.getByRole('link', { name: /^(Your check-in is ready|Carry on with your check-in)/ }).click()
}
const next = (page: Page) => button(page, 'Continue').click()
const reaches = async (page: Page, title: string) => expect(heading(page, title)).toBeFocused()
const progress = (page: Page) => page.getByText(/^Step \d of \d$/)
const promiseEnd = (page: Page) => page.getByRole('region', { name: 'Dining under $80' })
const comeBack = (page: Page) => page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')))
/** From the start of one with nothing between the bank and last week's promise. */
async function toReview(page: Page) {
  await signIn(page)
  await openCheckin(page)
  await reaches(page, TITLES.catchUp)
  await next(page)
  await reaches(page, TITLES.review)
}
const promises = (w: World) => loadPromises(w.db)
const kept = (w: World) => loadCheckins(w.db).then((all) => all.find((c) => c.dueDate === '2027-01-10'))

test('what is being promised is read out by one part that stays when another idea is chosen', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await w.account('Car loan', 'loan', usd(-9000))
  await w.job('Trip', 'goal', { target: usd(500) })
  await clock.to('2027-01-10T18:00:00Z', w)
  await signIn(page)
  await openCheckin(page)
  await next(page)
  await reaches(page, TITLES.promise)
  const said = page.locator('form > .unseen[aria-live]')
  await expect(said).toHaveCount(1)
  await expect(said).toHaveText('')
  const part = await said.elementHandle()
  const says = async (words: string) => {
    await expect(said).toContainText(words)
    await expect(page.locator('.promising')).toContainText(words)
    await expect(page.locator('main [aria-live], main [role=status]').filter({ hasText: words })).toHaveCount(1)
    expect(await part!.evaluate((e) => e.isConnected)).toBe(true)
  }
  await page.getByRole('radio', { name: 'Something else' }).or(page.getByRole('radio', { name: 'Choose a promise' })).check()
  await page.getByLabel('What kind of promise?').selectOption({ label: 'Put money in a job' })
  await page.getByLabel('Which job?').selectOption({ label: 'Trip' })
  await page.getByLabel('Put in').fill('20')
  await says("You're promising: $20 to Trip")
  await page.getByLabel('What kind of promise?').selectOption({ label: 'Pay off some debt' })
  await page.getByLabel('Which debt?').selectOption({ index: 1 })
  await page.getByLabel('Take off the debt').fill('50')
  await says('never moves money')
  await says("You're promising: ")
  await page.getByRole('radio', { name: 'No promise this week' }).check()
  await expect(said).toHaveText('')
})

test('a promise is made, left half way, picked up at the same step, and looked at a week later', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-10T18:00:00Z', w)
  await signIn(page)
  await openCheckin(page)
  await reaches(page, TITLES.catchUp)
  await expect(progress(page)).toHaveText('Step 1 of 2')
  await expect(page.getByRole('navigation')).toHaveCount(0)
  await next(page)
  await reaches(page, TITLES.promise)
  await expect(progress(page)).toHaveText('Step 2 of 2')
  await expect.poll(async () => (await kept(w))?.step).toBe('make_promise')

  await page.getByRole('link', { name: 'Close the check-in' }).click()
  await expect(heading(page, 'All your money has a job')).toBeFocused()
  await openCheckin(page)
  await expect(heading(page, TITLES.promise)).toBeVisible()
  await page.reload()
  await expect(heading(page, TITLES.promise)).toBeVisible()

  await page.getByRole('radio', { name: 'Choose a promise' }).check()
  await page.getByLabel('Which job?').selectOption({ label: 'Dining' })
  await page.getByLabel('Spend no more than').fill('80')
  await expect(page.locator('.promising')).toContainText("You're promising: Dining under $80")
  await button(page, 'Finish check-in').click()
  await reaches(page, TITLES.done)
  await expect(page.getByText('It was finished on another device.')).toHaveCount(0)
  await expect(page.getByRole('region', { name: "This week's promise" })).toContainText('Dining under $80')
  await expect(page.getByRole('region', { name: 'Next check-in' })).toContainText('Sunday, Jan 17')
  expect(await promises(w)).toMatchObject([{ kind: 'limit', amount: usd(80), madeOn: '2027-01-10', result: 'open' }])
  expect(await kept(w)).toMatchObject({ finishedOn: '2027-01-10', unassignedAtFinish: 0, step: null })

  await clock.to('2027-01-13T18:00:00Z', w)
  await spend(w, 79)
  await clock.to('2027-01-17T18:00:00Z', w)
  await page.goto('/')
  await openCheckin(page)
  await reaches(page, TITLES.catchUp)
  await next(page)
  await reaches(page, TITLES.review)
  await expect(promiseEnd(page)).toContainText('Kept: $79 of $80')
  await expect(promiseEnd(page)).toContainText('Jan 10 to Jan 16')
  await expect(button(page, 'I did keep it')).toHaveCount(0)
  await next(page)
  await page.getByRole('radio', { name: 'No promise this week' }).check()
  await button(page, 'Finish check-in').click()
  await reaches(page, TITLES.done)
  await expect(page.getByRole('region', { name: "Last week's promise" })).toContainText('Kept: $79 of $80')
  await expect(page.getByText('No promise this week.')).toBeVisible()
  expect(await promises(w)).toMatchObject([{ result: 'kept', actual: usd(79), decidedBy: 'app' }])
})

test('a miss shows the gap and offers a smaller promise', async ({ page, backend, person, clock }) => {
  const w = await promised({ backend, person }, DINING_80)
  await clock.to('2027-01-06T18:00:00Z', w)
  await spend(w, 95)
  await clock.to('2027-01-10T18:00:00Z', w)
  await toReview(page)
  await expect(promiseEnd(page)).toContainText('$95 of $80, $15 over')
  await expect(page.getByRole('region', { name: 'Try a smaller one this week?' })).toContainText('Dining under $90')
  await button(page, 'Choose $90').click()
  await reaches(page, TITLES.promise)
  await expect(page.getByText('Last week: Dining under $80')).toBeVisible()
  await expect(page.getByLabel('Spend no more than')).toHaveValue('90')
  await button(page, 'Finish check-in').click()
  await reaches(page, TITLES.done)
  expect((await promises(w)).toSorted((a, b) => (a.madeOn < b.madeOn ? -1 : 1))).toMatchObject([
    { result: 'missed', actual: usd(95), decidedBy: 'app' },
    { result: 'open', amount: usd(90), madeOn: '2027-01-10' },
  ])
})

test('"I did keep it" is kept beside the number, on any device, and can be taken back', async ({ page, backend, person, clock }) => {
  const w = await promised({ backend, person }, DINING_80)
  await clock.to('2027-01-06T18:00:00Z', w)
  await spend(w, 95)
  await clock.to('2027-01-10T18:00:00Z', w)
  await toReview(page)
  await button(page, 'I did keep it').click()
  await expect(promiseEnd(page)).toContainText('Kept, as you said')
  await expect(promiseEnd(page)).toContainText('The app counted $95 of $80.')
  await expect(page.getByText('Try a smaller one this week?')).toHaveCount(0)
  await expect.poll(async () => (await kept(w))?.said).toBe('kept')
  await page.reload()
  await expect(promiseEnd(page)).toContainText('Kept, as you said')
  await button(page, "Use the app's count instead").click()
  await expect(promiseEnd(page)).toContainText('$15 over')
  await button(page, 'I did keep it').click()
  await next(page)
  await page.getByRole('radio', { name: 'No promise this week' }).check()
  await button(page, 'Finish check-in').click()
  await reaches(page, TITLES.done)
  expect(await promises(w)).toMatchObject([{ result: 'kept', actual: usd(95), decidedBy: 'user' }])
})

test.describe('keeping the place', () => {
  const KEEP = '/rpc/keep_checkin_place'
  const overspent = async (where: Where, clock: Clock) => {
    const w = await promised(where, DINING_80)
    await clock.to('2027-01-06T18:00:00Z', w)
    await spend(w, 95)
    await clock.to('2027-01-10T18:00:00Z', w)
    return w
  }

  test('never holds up finishing, however slow it is', async ({ page, backend, person, clock, network }) => {
    const w = await overspent({ backend, person }, clock)
    await toReview(page)
    await expect.poll(async () => (await kept(w))?.step).toBe('review_promise')
    const release = network.hold(KEEP)
    await button(page, 'I did keep it').click()
    await next(page)
    await reaches(page, TITLES.promise)
    await page.getByRole('radio', { name: 'No promise this week' }).check()
    await expect(button(page, 'Finish check-in')).toBeEnabled({ timeout: 1000 })
    await button(page, 'Finish check-in').click()
    await reaches(page, TITLES.done)
    release('sent')
    await page.waitForLoadState('networkidle')
    await expect(page.getByText(/wasn't saved|couldn't/)).toHaveCount(0)
    expect(await promises(w)).toMatchObject([{ result: 'kept', actual: usd(95), decidedBy: 'user' }])
    expect(await kept(w)).toMatchObject({ step: null, finishedOn: '2027-01-10' })
  })

  test('still happens when they leave during another save', async ({ page, backend, person, clock, network }) => {
    const w = await world({ backend, person })
    await clock.to('2027-01-10T18:00:00Z', w)
    await w.job('Fun', 'spending')
    await w.spend('Fun', usd(38))
    await signIn(page)
    await openCheckin(page)
    await next(page)
    await reaches(page, TITLES.cover)
    await expect.poll(async () => (await kept(w))?.step).toBe('cover')
    const release = network.hold('/rpc/assign_money')
    await button(page, 'Cover it: Fun').click()
    await button(page, 'Move money').click()
    await button(page, 'Leave it for later').click()
    await page.getByRole('link', { name: 'Close the check-in' }).click()
    release('sent')
    await expect.poll(async () => (await kept(w))?.step).not.toBe('cover')
  })

  for (const [slow, path, method] of [['the save of it', KEEP, 'POST'], ['the load after it', '/checkins', 'GET']] as const) {
    test(`is there on coming straight back, even while ${slow} is slow`, async ({ page, backend, person, clock, network }) => {
      const w = await overspent({ backend, person }, clock)
      await toReview(page)
      await expect.poll(async () => (await kept(w))?.step).toBe('review_promise')
      await page.waitForLoadState('networkidle')
      const release = network.hold(path, method)
      await button(page, 'I did keep it').click()
      await next(page)
      await reaches(page, TITLES.promise)
      await page.getByRole('link', { name: 'Close the check-in' }).click()
      await openCheckin(page)
      await reaches(page, TITLES.promise)
      await expect(page.getByText('Kept, as you said')).toBeVisible()
      release('sent')
      await expect.poll(async () => await kept(w)).toMatchObject({ step: 'make_promise', said: 'kept' })
    })
  }

  test('that fails is said once, and goes when the next one is kept', async ({ page, backend, person, clock, network }) => {
    const w = await overspent({ backend, person }, clock)
    await toReview(page)
    await expect.poll(async () => (await kept(w))?.step).toBe('review_promise')
    network.fail('POST', KEEP, 'refused', 2)
    const said = notices(page).getByText("We couldn't keep your place in the check-in.")
    await next(page)
    await expect(said).toHaveCount(1)
    await button(page, 'Back').click()
    await page.waitForLoadState('networkidle')
    await expect(said).toHaveCount(1)
    await expect(spoken(page).getByText("We couldn't keep your place in the check-in.")).toHaveCount(1)
    await next(page)
    await expect(said).toHaveCount(0)
    expect((await kept(w))?.step).toBe('make_promise')
  })

  test('on one device never takes back what was said on another', async ({ page, backend, person, clock }) => {
    const w = await overspent({ backend, person }, clock)
    await toReview(page)
    await expect.poll(async () => (await kept(w))?.step).toBe('review_promise')
    await saveCheckinPlace(w.db, { dueDate: '2027-01-10', step: 'review_promise', answer: { said: 'kept', saw: null } })
    await next(page)
    await expect.poll(async () => (await kept(w))?.step).toBe('make_promise')
    expect((await kept(w))?.said).toBe('kept')
    await expect(page.getByText('Kept, as you said')).toBeVisible()
  })

  const elsewhere = (w: World, place: Omit<Place, 'dueDate'>) => saveCheckinPlace(w.db, { dueDate: '2027-01-10', ...place })
  /** Waits until this is what the app has loaded, which is later than its being in the database. */
  const loaded = (page: Page, place: Record<string, unknown>) =>
    expect
      .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('saved-copy')!).data.checkins.find((c: { dueDate: string }) => c.dueDate === '2027-01-10')))
      .toMatchObject(place)
  const CHANGED = 'Your answer about the promise was changed on another device, so this one was not kept.'

  test('sends an answer once, so one taken back elsewhere stays taken back', async ({ page, backend, person, clock }) => {
    const w = await overspent({ backend, person }, clock)
    await toReview(page)
    await button(page, 'I did keep it').click()
    await loaded(page, { said: 'kept' })
    await elsewhere(w, { step: 'review_promise', answer: { said: null, saw: 'kept' } })
    await next(page)
    await expect.poll(async () => (await kept(w))?.step).toBe('make_promise')
    expect((await kept(w))?.said).toBeNull()
    await expect(page.getByText('$95 of $80, $15 over')).toBeVisible()
    await page.getByRole('radio', { name: 'No promise this week' }).check()
    await button(page, 'Finish check-in').click()
    await reaches(page, TITLES.done)
    expect(await promises(w)).toMatchObject([{ result: 'missed', decidedBy: 'app' }])
  })

  for (const [how, answer] of [['only the step moved', undefined], ['another answer was kept', { said: 'missed', saw: null }]] as const) {
    test(`${answer ? 'forgets' : 'holds on to'} an answer that failed, when ${how} elsewhere`, async ({ page, backend, person, clock, network }) => {
      const w = await overspent({ backend, person }, clock)
      await toReview(page)
      await loaded(page, { step: 'review_promise' })
      network.fail('POST', KEEP)
      await button(page, 'I did keep it').click()
      await expect(notices(page).getByText("We couldn't keep your place in the check-in.")).toBeVisible()
      await expect(page.getByText('Kept, as you said')).toBeVisible()
      await elsewhere(w, { step: 'make_promise', ...(answer && { answer }) })
      await page.getByRole('link', { name: 'Close the check-in' }).click()
      await comeBack(page)
      await loaded(page, { step: 'make_promise' })
      await openCheckin(page)
      await reaches(page, TITLES.promise)
      await expect(page.getByText('Kept, as you said')).toHaveCount(answer ? 0 : 1)
      if (answer) return expect(page.getByText('$95 of $80, $15 over')).toBeVisible()
      // It goes with whatever is kept next.
      await button(page, 'Back').click()
      await expect.poll(async () => await kept(w)).toMatchObject({ step: 'review_promise', said: 'kept' })
    })
  }

  test('that failed is still where they come back to on this device', async ({ page, backend, person, clock, network }) => {
    const w = await overspent({ backend, person }, clock)
    await toReview(page)
    await loaded(page, { step: 'review_promise' })
    network.fail('POST', KEEP)
    await next(page)
    await expect(notices(page).getByText("We couldn't keep your place in the check-in.")).toBeVisible()
    await page.getByRole('link', { name: 'Close the check-in' }).click()
    await page.waitForLoadState('networkidle')
    expect((await kept(w))?.step).toBe('review_promise')
    await openCheckin(page)
    await reaches(page, TITLES.promise)
  })

  test('changes an answer whose reply was lost, without blaming another device', async ({ page, backend, person, clock, network }) => {
    const w = await overspent({ backend, person }, clock)
    await toReview(page)
    await loaded(page, { step: 'review_promise' })
    network.fail('POST', KEEP, 'lost')
    const release = network.hold(KEEP)
    await button(page, 'I did keep it').click()
    await button(page, "Use the app's count instead").click()
    release('sent')
    await expect.poll(async () => (await kept(w))?.said).toBe('kept')
    await expect.poll(async () => (await kept(w))?.said).toBeNull()
    await loaded(page, { said: null })
    await expect(promiseEnd(page)).toContainText('$15 over')
    await expect(page.getByText(CHANGED)).toHaveCount(0)
  })

  test('says an answer gave way only once the other one is on screen', async ({ page, backend, person, clock, network }) => {
    const w = await overspent({ backend, person }, clock)
    await toReview(page)
    await loaded(page, { step: 'review_promise' })
    await page.waitForLoadState('networkidle')
    await elsewhere(w, { step: 'review_promise', answer: { said: 'missed', saw: null } })
    // The load after the save.
    const looks: string[] = []
    page.on('request', (r) => r.method() === 'GET' && r.url().includes('/checkins') && looks.push(r.url()))
    const release = network.hold('/checkins', 'GET')
    await button(page, 'I did keep it').click()
    await expect.poll(() => looks.length).toBe(1)
    await expect(promiseEnd(page)).toContainText('Kept, as you said')
    await expect(page.getByText(CHANGED)).toHaveCount(0)
    release('sent')
    await expect(notices(page).getByText(CHANGED)).toBeVisible()
    await expect(promiseEnd(page)).toContainText('$15 over')
  })

  test('sends an answer that failed with the next step, when nothing else was kept since', async ({ page, backend, person, clock, network }) => {
    const w = await overspent({ backend, person }, clock)
    await toReview(page)
    await loaded(page, { step: 'review_promise' })
    network.fail('POST', KEEP)
    await button(page, 'I did keep it').click()
    await expect(notices(page).getByText("We couldn't keep your place in the check-in.")).toBeVisible()
    await next(page)
    await expect.poll(() => kept(w)).toMatchObject({ step: 'make_promise', said: 'kept' })
  })

  for (const other of [false, true]) {
    test(`an answer given offline is ${other ? 'dropped, and says so, if another came first' : 'kept once back online'}`, async ({ page, backend, person, clock, network }) => {
      const w = await overspent({ backend, person }, clock)
      await toReview(page)
      await loaded(page, { step: 'review_promise' })
      await network.setOffline(true)
      await button(page, 'I did keep it').click()
      if (other) await elsewhere(w, { step: 'review_promise', answer: { said: 'missed', saw: null } })
      await network.setOffline(false)
      if (other) {
        await expect(notices(page).getByText(CHANGED)).toBeVisible()
        await expect(promiseEnd(page)).toContainText('$15 over')
      } else await expect.poll(async () => (await kept(w))?.said).toBe('kept')
      await loaded(page, { said: other ? 'missed' : 'kept' })
      expect((await kept(w))?.said).toBe(other ? 'missed' : 'kept')
      await expect(notices(page).getByText(CHANGED)).toHaveCount(other ? 1 : 0)
    })
  }

  test('keeps the last of several quick answers, though none was loaded in between', async ({ page, backend, person, clock, network }) => {
    const w = await overspent({ backend, person }, clock)
    await toReview(page)
    await loaded(page, { step: 'review_promise' })
    let saves = 0
    page.on('requestfinished', (r) => r.method() === 'POST' && r.url().endsWith(KEEP) && saves++)
    const release = network.hold(KEEP)
    await button(page, 'I did keep it').click()
    await button(page, "Use the app's count instead").click()
    await button(page, 'I did keep it').click()
    await button(page, "Use the app's count instead").click()
    release('sent')
    // The first answer is saved before the last, so only the last being loaded shows both were.
    await expect.poll(() => saves).toBe(2)
    await loaded(page, { said: null })
    await expect(promiseEnd(page)).toContainText('$15 over')
    expect((await kept(w))?.said).toBeNull()
    await expect(page.getByText(CHANGED)).toHaveCount(0)
  })
})

test.describe('a change elsewhere that alters nothing on screen', () => {
  /** Finishes, with a job renamed on another device just before each of the first `times` tries reaches the database. */
  const finishDuring = async (times: number, { page, w, network }: { page: Page; w: World; network: Network }) => {
    const keys: string[] = []
    const releases = Array.from({ length: times }, () => network.hold('/rpc/finish_checkin'))
    page.on('request', (r) => r.url().endsWith('/rpc/finish_checkin') && keys.push(r.postDataJSON().p_key))
    await button(page, 'Finish check-in').click()
    for (const [i, release] of releases.entries()) {
      await expect.poll(() => keys.length).toBe(i + 1)
      await updateJob(w.db, w.jobs.Rent!, { name: `Rent ${i}` }, { today: w.today })
      release('sent')
    }
    return keys
  }
  const ready = async (where: Where, page: Page, clock: Clock) => {
    const w = await promised(where, DINING_80)
    await clock.to('2027-01-10T18:00:00Z', w)
    await toReview(page)
    await next(page)
    await page.getByRole('radio', { name: 'No promise this week' }).check()
    return w
  }

  test('does not stop finishing: it is tried once more, as a new save', async ({ page, backend, person, clock, network }) => {
    const w = await ready({ backend, person }, page, clock)
    const keys = await finishDuring(1, { page, w, network })
    await reaches(page, TITLES.done)
    expect(new Set(keys).size).toBe(2)
    await expect(page.getByText('It was finished on another device.')).toHaveCount(0)
    await expect(page.getByText('The figures have changed')).toHaveCount(0)
    expect(await promises(w)).toMatchObject([{ result: 'kept', actual: 0 }])
  })

  test('is said if it happens twice, and no third is sent', async ({ page, backend, person, clock, network }) => {
    const w = await ready({ backend, person }, page, clock)
    const keys = await finishDuring(2, { page, w, network })
    await expect(page.getByRole('alert')).toContainText('The figures have changed since you last saw them')
    expect(keys).toHaveLength(2)
    expect(await promises(w)).toMatchObject([{ result: 'open' }])
  })
})

test('a purchase on another device is never missed by the result that is recorded', async ({ page, backend, person, clock }) => {
  const w = await promised({ backend, person }, DINING_80)
  await clock.to('2027-01-10T18:00:00Z', w)
  await toReview(page)
  await expect(promiseEnd(page)).toContainText('Kept: $0 of $80')
  await next(page)
  await page.getByRole('radio', { name: 'No promise this week' }).check()
  await expect.poll(async () => (await kept(w))?.step).toBe('make_promise')
  await page.waitForLoadState('networkidle')
  w.today = '2027-01-08'
  await spend(w, 95)
  await button(page, 'Finish check-in').click()
  await expect(page.getByRole('alert')).toContainText('The figures have changed since you last saw them')
  await expect(page.getByText('$95 of $80, $15 over')).toBeVisible()
  expect(await promises(w)).toMatchObject([{ result: 'open' }])
  await button(page, 'Finish check-in').click()
  await reaches(page, TITLES.done)
  expect(await promises(w)).toMatchObject([{ result: 'missed', actual: usd(95), decidedBy: 'app' }])
})

test('nor is one that lands between the last look and the save', async ({ page, backend, person, clock, network }) => {
  const w = await promised({ backend, person }, DINING_80)
  await clock.to('2027-01-10T18:00:00Z', w)
  await toReview(page)
  await next(page)
  await page.getByRole('radio', { name: 'No promise this week' }).check()
  await expect.poll(async () => (await kept(w))?.step).toBe('make_promise')
  const release = network.hold('/rpc/finish_checkin')
  const sent = page.waitForRequest((r) => r.url().endsWith('/rpc/finish_checkin'))
  await button(page, 'Finish check-in').click()
  await sent
  w.today = '2027-01-08'
  await spend(w, 95)
  release('sent')
  await expect(page.getByRole('alert')).toContainText('The figures have changed since you last saw them')
  expect(await promises(w)).toMatchObject([{ result: 'open' }])
  await button(page, 'Finish check-in').click()
  await reaches(page, TITLES.done)
  expect(await promises(w)).toMatchObject([{ result: 'missed', actual: usd(95), decidedBy: 'app' }])
})

test('paying what was planned keeps a promise, even when new purchases used it all up', async ({ page, backend, person, clock }) => {
  const w = await begin({ backend, person }, { card: true })
  await spend(w, 200, 'Visa')
  const pay: FinishCheckin['next'] = { kind: 'pay_debt', targetId: w.accounts.Visa!, amount: usd(150), text: '$150 to Visa', payTold: usd(350) }
  await finish(w, { next: pay })
  await clock.to('2027-01-05T18:00:00Z', w)
  await spend(w, 150, 'Visa')
  await payCard(w, usd(350))
  await clock.to('2027-01-10T18:00:00Z', w)
  await signIn(page)
  await openCheckin(page)
  await next(page)
  const end = page.getByRole('region', { name: '$150 to Visa' })
  await expect(heading(page, TITLES.review)).toBeVisible()
  await expect(end).toContainText('Kept')
  await expect(end).toContainText('You paid the $350 you planned; new purchases used it up.')
})

/** A payment from checking to the card that all goes to new purchases. */
async function payCard(w: World, amount: Cents) {
  const row = (accountId: string, cents: Cents) => ({
    accountId, date: w.today, amount: cents, description: 'Payment', merchant: 'Payment', confirmed: true, counted: true, splits: [{ jobId: null, amount: cents }],
  })
  await addTxns(w.db, [row(w.accounts.Everyday!, -amount), row(w.accounts.Visa!, amount)], crypto.randomUUID())
  const { txns } = await w.load()
  const of = (cents: Cents) => txns.find((t) => t.description === 'Payment' && t.amount === cents)!.id
  await saveTransfer(w.db, { outTxnId: of(-amount), inTxnId: of(amount) })
}

test('a promise too young to look at carries on: no review, and no new promise', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  // The Jan 10 check-in is finished late, on Saturday. Sunday's comes a day later.
  await clock.to('2027-01-16T18:00:00Z', w)
  await finish(w, { dueDate: '2027-01-10', next: DINING_80(w) })
  await clock.to('2027-01-17T18:00:00Z', w)
  await spend(w, 20)
  await signIn(page)
  const card = page.getByRole('region', { name: "This week's promise" })
  // Today's spending is in it, because it is judged on Jan 24 and not today.
  await expect(card).toContainText('$20 spent')
  await openCheckin(page)
  await reaches(page, TITLES.catchUp)
  await expect(progress(page)).toHaveText('Step 1 of 1')
  await button(page, 'Finish check-in').click()
  await reaches(page, TITLES.done)
  await expect(card).toContainText('Your promise carries on')
  await expect(card).toContainText('$20 spent')
  await expect(card).toContainText("We'll look at how it went on Sunday, Jan 24.")
  expect(await promises(w)).toMatchObject([{ result: 'open', madeOn: '2027-01-16' }])
})

test('weeks away make one check-in, with no fuss', async ({ page, backend, person, clock }) => {
  const w = await promised({ backend, person }, DINING_80)
  await clock.to('2027-01-05T18:00:00Z', w)
  await spend(w, 50)
  await clock.to('2027-02-20T18:00:00Z', w)
  await spend(w, 100)
  await toReviewAfterLong(page)
  // Only its own week counts.
  await expect(promiseEnd(page)).toContainText('Kept: $50 of $80')
  await expect(promiseEnd(page)).toContainText('Jan 3 to Jan 9')
  await next(page)
  await page.getByRole('radio', { name: 'No promise this week' }).check()
  await button(page, 'Finish check-in').click()
  await reaches(page, TITLES.done)
  await expect(page.getByRole('region', { name: 'Next check-in' })).toContainText('Sunday, Feb 21')
  await page.getByRole('link', { name: 'Back to Home' }).click()
  await expect(page.getByRole('link', { name: /^Next check-in/ })).toBeVisible()
  expect((await loadCheckins(w.db)).filter((c) => c.finishedOn !== null)).toHaveLength(2)
})
async function toReviewAfterLong(page: Page) {
  await signIn(page)
  await openCheckin(page)
  await expect(page.getByText('Good to see you. This one check-in covers everything since Jan 3.')).toBeVisible()
  await next(page)
  await reaches(page, TITLES.review)
}

test('a promise in their own words waits for their answer', async ({ page, backend, person, clock }) => {
  const w = await promised({ backend, person }, () => ({ kind: 'own_words', targetId: null, amount: null, text: 'Call about the insurance', payTold: null }))
  await clock.to('2027-01-10T18:00:00Z', w)
  await toReview(page)
  await next(page)
  await expect(page.getByText('Say how it went first.')).toBeVisible()
  await page.getByRole('radio', { name: 'Not this time' }).check()
  await next(page)
  await reaches(page, TITLES.promise)
  await button(page, 'Finish check-in').click()
  await expect(page.getByText('Pick a promise, or no promise this week.')).toBeVisible()
  await page.getByRole('radio', { name: /^(Something else|Choose a promise)/ }).check()
  await page.getByLabel('What kind of promise?').selectOption({ label: 'Something in my own words' })
  await page.getByLabel('What will you do?').fill('  Cancel the gym  ')
  await button(page, 'Finish check-in').click()
  await reaches(page, TITLES.done)
  const saved = (await promises(w)).toSorted((a, b) => (a.madeOn < b.madeOn ? -1 : 1))
  expect(saved).toMatchObject([
    { result: 'missed', actual: null, decidedBy: 'user' },
    { result: 'open', kind: 'own_words', text: 'Cancel the gym' },
  ])
})

test('a debt promise says up front what to pay and why, and that is what is recorded', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person }, { card: true })
  await clock.to('2027-01-10T18:00:00Z', w)
  await spend(w, 200, 'Visa')
  await signIn(page)
  await openCheckin(page)
  await next(page)
  await reaches(page, TITLES.promise)
  await page.getByRole('radio', { name: /^(Something else|Choose a promise)/ }).check()
  await page.getByLabel('What kind of promise?').selectOption({ label: 'Pay off some debt' })
  await page.getByLabel('Which debt?').selectOption({ label: 'Visa' })
  await page.getByLabel('Take off the debt').fill('150')
  await expect(page.locator('.promising').getByText('$150 off the old balance means paying $350 to Visa, because $200 is new purchases.')).toBeVisible()

  // Something more is charged elsewhere. What is on screen is refused, then put right, and only then saved.
  await spend(w, 10, 'Visa')
  await button(page, 'Finish check-in').click()
  await expect(page.getByRole('alert')).toContainText('The figures have changed')
  await expect(page.locator('.promising').getByText('means paying $360 to Visa, because $210 is new purchases.')).toBeVisible()
  expect(await promises(w)).toEqual([])
  await button(page, 'Finish check-in').click()
  await reaches(page, TITLES.done)
  await expect(page.getByRole('region', { name: "This week's promise" })).toContainText('Pay $360 by Jan 17')
  expect(await promises(w)).toMatchObject([{ kind: 'pay_debt', amount: usd(150), payTold: usd(360) }])
})

test.describe('when finishing goes wrong', () => {
  const ready = async (page: Page, where: Where, clock: Clock) => {
    const w = await world(where)
    await clock.to('2027-01-10T18:00:00Z', w)
    await signIn(page)
    await openCheckin(page)
    await next(page)
    await reaches(page, TITLES.promise)
    await page.getByRole('radio', { name: 'Choose a promise' }).check()
    await page.getByLabel('Which job?').selectOption({ label: 'Dining' })
    await page.getByLabel('Spend no more than').fill('75')
    await expect(button(page, 'Finish check-in')).toBeEnabled()
    return w
  }

  test('a lost reply is found out, and there is one check-in and one promise', async ({ page, backend, person, clock, network }) => {
    const w = await ready(page, { backend, person }, clock)
    network.fail('POST', '/rpc/finish_checkin', 'lost')
    await button(page, 'Finish check-in').click()
    await reaches(page, TITLES.done)
    await expect(page.getByText('It was finished on another device.')).toHaveCount(0)
    expect(await promises(w)).toHaveLength(1)
    expect((await loadCheckins(w.db)).filter((c) => c.finishedOn === '2027-01-10')).toHaveLength(1)
  })

  test('one that never arrived is said, and keeps what was typed', async ({ page, backend, person, clock, network }) => {
    const w = await ready(page, { backend, person }, clock)
    network.fail('POST', '/rpc/finish_checkin', 'refused')
    await button(page, 'Finish check-in').click()
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(page.getByLabel('Spend no more than')).toHaveValue('75')
    expect(await promises(w)).toEqual([])
    await button(page, 'Finish check-in').click()
    await reaches(page, TITLES.done)
    expect(await promises(w)).toHaveLength(1)
  })

  test('one already finished on another device is not finished again', async ({ page, backend, person, clock }) => {
    const w = await ready(page, { backend, person }, clock)
    await finish(w, { next: DINING_80(w) })
    await button(page, 'Finish check-in').click()
    await reaches(page, TITLES.done)
    await expect(page.getByText('It was finished on another device.')).toBeVisible()
    await expect(notices(page)).toContainText("Your last change wasn't saved. That check-in is already finished.")
    await expect(page.getByRole('region', { name: "This week's promise" })).toContainText('Dining under $80')
    expect(await promises(w)).toMatchObject([{ amount: usd(80) }])
  })

  test('offline can look but not finish', async ({ page, backend, person, clock, network }) => {
    await ready(page, { backend, person }, clock)
    await network.setOffline(true)
    await expect(button(page, 'Finish check-in')).toBeDisabled()
    await button(page, 'Back').click()
    await expect(heading(page, TITLES.catchUp)).toBeVisible()
    await network.setOffline(false)
    await next(page)
    await expect(page.getByLabel('Spend no more than')).toHaveValue('75')
    await expect(button(page, 'Finish check-in')).toBeEnabled()
  })
})

test('the fields of a promise open under the one that is chosen', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-10T18:00:00Z', w)
  await spend(w, 79)
  await signIn(page)
  await openCheckin(page)
  await next(page)
  await reaches(page, TITLES.promise)
  await expect(page.getByLabel('Spend no more than')).toHaveCount(0)
  const idea = page.getByRole('radio', { name: /^Dining under/ })
  const none = page.getByRole('radio', { name: 'No promise this week' })
  const top = async (it: Locator) => (await it.boundingBox())!.y
  await idea.check()
  expect(await top(page.getByLabel('Spend no more than'))).toBeGreaterThan(await top(idea))
  expect(await top(page.getByLabel('Spend no more than'))).toBeLessThan(await top(page.getByRole('radio', { name: 'Something else' })))
  await page.getByRole('radio', { name: 'Something else' }).check()
  expect(await top(page.getByLabel('Which job?'))).toBeGreaterThan(await top(page.getByRole('radio', { name: 'Something else' })))
  expect(await top(page.getByLabel('Which job?'))).toBeLessThan(await top(none))
  await expect(page.locator('main .card')).toHaveCount(1)
  expect(await faults(page)).toEqual([])
})

test('an amount being typed keeps its place when the idea it is under goes', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-10T18:00:00Z', w)
  await spend(w, 79)
  await signIn(page)
  await openCheckin(page)
  await next(page)
  await page.getByRole('radio', { name: /^Dining under/ }).check()
  await page.getByLabel('Spend no more than').fill('75')
  // The rest of Dining is spent on another device, so there is nothing left to suggest a limit from.
  await spend(w, 321)
  await comeBack(page)
  await expect(page.getByRole('radio', { name: 'Choose a promise' })).toBeChecked()
  await expect(page.getByLabel('Spend no more than')).toBeFocused()
  await expect(page.getByLabel('Spend no more than')).toHaveValue('75')
})

test('it keeps its place too when another idea stood after that one', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-10T18:00:00Z', w)
  await spend(w, 79)
  await w.job('Trip', 'goal', { target: usd(500) })
  await signIn(page)
  await openCheckin(page)
  await next(page)
  const ideas = page.getByRole('radio')
  await reaches(page, TITLES.promise)
  await expect(ideas).toHaveCount(4)
  await expect(ideas.nth(1)).toHaveAccessibleName(/Trip/)
  await page.getByRole('radio', { name: /^Dining under/ }).check()
  await page.getByLabel('Spend no more than').fill('75')
  await spend(w, 321)
  await comeBack(page)
  await expect(page.getByRole('radio', { name: 'Something else' })).toBeChecked()
  await expect(ideas).toHaveCount(3)
  await expect(page.getByLabel('Spend no more than')).toBeFocused()
  await expect(page.getByLabel('Spend no more than')).toHaveValue('75')
})

test('every step there is something for, in order, with the work done in each', async ({ page, backend, person, clock }, info) => {
  const w = await promised({ backend, person }, DINING_80)
  await clock.to('2027-01-10T18:00:00Z', w)
  await w.job('Phone', 'bill', { target: usd(45), dueDate: '2027-01-14', repeat: 'monthly' })
  await w.job('Fun', 'spending')
  await w.spend('Fun', usd(38))
  await w.spend(null, usd(12))
  await addTxns(w.db, [{
    accountId: w.accounts.Everyday!, date: w.today, amount: usd(500), description: 'Pay', merchant: 'Pay', confirmed: true, counted: true, splits: [{ jobId: null, amount: usd(500) }],
  }], crypto.randomUUID())
  await signIn(page)
  await openCheckin(page)
  await reaches(page, TITLES.catchUp)
  await expect(progress(page)).toHaveText('Step 1 of 6')
  expect(await faults(page)).toEqual([])
  const width = [info.project.name === 'desktop' ? 720 : 362]
  expect(await panelWidths(page)).toEqual(width)
  await expect(page.locator('main .card')).toHaveCount(1)
  expect(await filled(page)).toEqual(['Continue'])
  await button(page, 'Add a transaction').click()
  await expect(button(page, 'Add it')).toBeVisible()
  expect(await filled(page)).toEqual(['Add it'])
  await button(page, 'Cancel').click()

  // The balance is said to match, then corrected, which clears the tick until the new one is known to match.
  const matches = page.getByRole('checkbox', { name: 'Everyday matches my bank' })
  await matches.check()
  await button(page, "It's different: Everyday").click()
  await page.getByLabel('What is the balance now?').fill('1440')
  await button(page, 'Save balance').click()
  await expect(page.getByText('Everyday is now $1,440.')).toBeVisible()
  await expect(matches).toBeChecked()
  await next(page)

  await reaches(page, TITLES.confirm)
  await expect(button(page, 'Leave 1 thing for later')).toBeVisible()
  const shop = (await w.load()).txns.find((t) => t.amount === usd(-12))!
  await giveJobs(w.db, [{ txn: shop, splits: [{ jobId: w.jobs.Dining!, amount: shop.amount }] }])
  await comeBack(page)
  // Done elsewhere meanwhile: it stays on screen, says so, and the way on is open.
  await expect(page.getByText('Nothing to check. Everything has a job.')).toBeVisible()
  await next(page)

  await reaches(page, TITLES.cover)
  await expect(progress(page)).toHaveText('Step 3 of 6')
  await button(page, 'Cover it: Fun').click()
  await expect(page.getByLabel('Amount')).toHaveValue('38')
  await button(page, 'Move money').click()
  await expect(page.getByText('Nothing is overspent now.')).toBeVisible()
  await next(page)

  await reaches(page, TITLES.assign)
  await expect(page.getByRole('region', { name: 'Bills coming up' })).toContainText('$45 short')
  // Not due yet, so not a problem yet.
  await expect(page.getByRole('region', { name: 'Bills coming up' }).locator('.words')).toHaveClass('words soon')
  const y = async (it: Locator) => (await it.boundingBox())!.y
  const bills = page.getByRole('region', { name: 'Bills coming up' })
  expect(await y(bills)).toBeGreaterThan(await y(page.locator('.blocks')))
  expect(await y(bills)).toBeLessThan(await y(page.locator('.suggestion').first()))
  await expect(bills.locator('.words.soon')).toHaveText('$45 short')
  await button(page, /^Give \$45 to Phone/).click()
  await expect(page.getByText('Bills coming up')).toHaveCount(0)
  expect(await faults(page)).toEqual([])
  expect(await panelWidths(page)).toEqual(width)
  await button(page, /^Leave \$\d+ for later$/).click()

  await reaches(page, TITLES.review)
  await button(page, 'Back').click()
  await reaches(page, TITLES.assign)
  await button(page, /^Leave/).click()
  await reaches(page, TITLES.review)
  expect(await faults(page)).toEqual([])
  expect(await panelWidths(page)).toEqual(width)
  await next(page)
  await reaches(page, TITLES.promise)
  expect(await faults(page)).toEqual([])
  expect(await panelWidths(page)).toEqual(width)
  await page.getByRole('radio', { name: 'No promise this week' }).check()
  await button(page, 'Finish check-in').click()
  await reaches(page, TITLES.done)
  expect(await faults(page)).toEqual([])
  expect(await panelWidths(page)).toEqual(width)
  const free = await w.free()
  expect(free).toBeGreaterThan(0)
  expect(await kept(w)).toMatchObject({ unassignedAtFinish: free })
})

/** Each opens a form with a filled button of its own, on the step that also finishes the check-in. */
const LAST: { title: string; opens: string; filled: string; prepare: (w: World) => Promise<unknown> }[] = [
  {
    title: TITLES.confirm, opens: 'Make it a bill', filled: 'Add this bill',
    prepare: async (w) => {
      const row = (date: string) => ({
        accountId: w.accounts.Everyday!, date, amount: usd(-20), description: 'Gym', merchant: 'Gym', confirmed: true, counted: true,
        splits: [{ jobId: w.jobs.Dining!, amount: usd(-20) }],
      })
      await addTxns(w.db, ['2026-11-16', '2026-12-16', '2027-01-16'].map(row), crypto.randomUUID())
    },
  },
  {
    title: TITLES.cover, opens: 'Cover it: Fun', filled: 'Move money',
    prepare: async (w) => {
      await w.job('Fun', 'spending')
      await w.spend('Fun', usd(38))
      // The same amount comes in, so that no money is free or missing and there is no step after this one.
      await addTxns(w.db, [{
        accountId: w.accounts.Everyday!, date: w.today, amount: usd(38), description: 'Pay', merchant: 'Pay', confirmed: true, counted: true,
        splits: [{ jobId: null, amount: usd(38) }],
      }], crypto.randomUUID())
    },
  },
]
/** Someone whose promise carries on past this check-in. */
async function carriedOn(where: Where, clock: Clock) {
  const w = await world(where)
  await clock.to('2027-01-16T18:00:00Z', w)
  await finish(w, { dueDate: '2027-01-10', next: DINING_80(w) })
  await clock.to('2027-01-17T18:00:00Z', w)
  return w
}

for (const { title, opens, filled: strong, prepare } of LAST) {
  test(`"${opens}" on the last step has the only filled button`, async ({ page, backend, person, clock }) => {
    const w = await carriedOn({ backend, person }, clock)
    await prepare(w)
    await signIn(page)
    await openCheckin(page)
    await next(page)
    await reaches(page, title)
    await expect(progress(page)).toHaveText('Step 2 of 2')
    expect(await filled(page)).toEqual(['Finish check-in'])
    await button(page, opens).click()
    await expect(button(page, strong)).toBeVisible()
    expect(await filled(page)).toEqual([strong])
    await button(page, 'Cancel').click()
    expect(await filled(page)).toEqual(['Finish check-in'])
  })
}

test('"Take it all back" on the last step is the only filled button', async ({ page, backend, person, clock }) => {
  const w = await carriedOn({ backend, person }, clock)
  // More than Dining holds, so two jobs can give some back.
  await w.spend(null, usd(500))
  await signIn(page)
  await openCheckin(page)
  await next(page)
  await button(page, 'Leave 1 thing for later').click()
  await reaches(page, TITLES.assign)
  await expect(progress(page)).toHaveText('Step 3 of 3')
  expect(await filled(page)).toEqual(['Take it all back'])
})

test('with one job to take money back from, the last step ends with the filled button', async ({ page, backend, person, clock }) => {
  const w = await carriedOn({ backend, person }, clock)
  await w.spend(null, usd(100))
  await signIn(page)
  await openCheckin(page)
  await next(page)
  await button(page, 'Leave 1 thing for later').click()
  await reaches(page, TITLES.assign)
  await expect(page.locator('.suggestion')).toHaveCount(1)
  await expect(button(page, 'Take it all back')).toHaveCount(0)
  expect(await filled(page)).toEqual(['Finish check-in'])
})

for (const text of [16, 32] as const) {
  test(`every step fits every width with text of ${text}px`, async ({ page, backend, person, clock }) => {
    test.setTimeout(90_000)
    const w = await promised({ backend, person }, DINING_80, { card: true })
    await clock.to('2027-01-10T18:00:00Z', w)
    await w.job('Phone', 'bill', { target: usd(1045.5), dueDate: '2027-01-14', repeat: 'monthly' })
    await w.job('Fun', 'spending')
    await w.spend('Fun', usd(1038.25))
    await spend(w, 95)
    await addTxns(w.db, [{
      accountId: w.accounts.Everyday!, date: w.today, amount: usd(3821.88), description: 'Pay', merchant: 'Pay', confirmed: true, counted: true, splits: [{ jobId: null, amount: usd(3821.88) }],
    }], crypto.randomUUID())
    const gym = (date: string) => ({
      accountId: w.accounts.Everyday!, date, amount: usd(-20), description: 'Gym', merchant: 'Gym', confirmed: true, counted: true, splits: [{ jobId: w.jobs.Dining!, amount: usd(-20) }],
    })
    await addTxns(w.db, ['2026-11-09', '2026-12-09', '2027-01-09'].map(gym), crypto.randomUUID())
    await setTextSize(page, text)
    // The map settles for a moment after each new width, and this is about where it comes to rest.
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await signIn(page)
    await openCheckin(page)
    const fits = async (step: string) => expect(await faultsAtEveryWidth(page), step).toEqual({})
    await reaches(page, TITLES.catchUp)
    await button(page, "It's different: Visa").click()
    await fits('correcting a balance')
    await next(page)
    await reaches(page, TITLES.confirm)
    await button(page, 'Make it a bill').click()
    await fits('a new bill')
    await button(page, /^Leave/).click()
    await reaches(page, TITLES.cover)
    await button(page, 'Cover it: Fun').click()
    await fits('covering')
    await button(page, /^Leave/).click()
    await reaches(page, TITLES.assign)
    await fits('giving')
    await button(page, /^Leave/).click()
    await reaches(page, TITLES.review)
    await fits('looking at the last promise')
    await next(page)
    await reaches(page, TITLES.promise)
    await fits('no promise yet')
    await page.getByRole('radio', { name: 'Something else' }).check()
    await page.getByLabel('What kind of promise?').selectOption({ label: 'Pay off some debt' })
    await page.getByLabel('Which debt?').selectOption({ label: 'Visa' })
    await page.getByLabel('Take off the debt').fill('150')
    await fits('a promise')
    await button(page, 'Finish check-in').click()
    await reaches(page, TITLES.done)
    await button(page, 'Change the day').click()
    await fits('done')
  })
}

test('a step finished elsewhere while away is passed over', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-10T18:00:00Z', w)
  await w.spend(null, usd(12))
  await signIn(page)
  await openCheckin(page)
  await next(page)
  await reaches(page, TITLES.confirm)
  await expect.poll(async () => (await kept(w))?.step).toBe('confirm')
  await page.getByRole('link', { name: 'Close the check-in' }).click()
  const shop = (await w.load()).txns.find((t) => t.amount === usd(-12))!
  await giveJobs(w.db, [{ txn: shop, splits: [{ jobId: w.jobs.Dining!, amount: shop.amount }] }])
  await expect(heading(page, "You've assigned $12 more than you have")).toBeVisible()
  await comeBack(page)
  await expect(heading(page, 'All your money has a job')).toBeVisible()
  await openCheckin(page)
  await reaches(page, TITLES.promise)
})

test('confirming together what another device has just settled says it was refused, once, with nothing left in the step', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-10T18:00:00Z', w)
  const shop = (merchant: string) => ({
    accountId: w.accounts.Everyday!, date: w.today, amount: usd(-12), description: merchant, merchant, confirmed: false, counted: true, splits: [{ jobId: w.jobs.Dining!, amount: usd(-12) }],
  })
  await addTxns(w.db, [shop('Corner Cafe'), shop('Lantern Books')], crypto.randomUUID())
  await signIn(page)
  await openCheckin(page)
  await next(page)
  await reaches(page, TITLES.confirm)
  await giveJobs(w.db, (await w.load()).txns.map((txn) => ({ txn, splits: txn.splits })))
  await button(page, 'All 2 are right').click()
  await expect(page.getByText('Nothing to check. Everything has a job.')).toBeVisible()
  const refused = 'Something has changed since, so nothing was done.'
  await expect(page.getByRole('main').getByRole('alert')).toHaveText([refused])
  await expect(page.getByText(refused)).toHaveCount(1)
  await next(page)
  await reaches(page, TITLES.promise)
  await expect(page.getByText(refused)).toHaveCount(0)
})

test('leaving to import a file has a way back to the same step', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-10T18:00:00Z', w)
  await signIn(page)
  await openCheckin(page)
  await next(page)
  await reaches(page, TITLES.promise)
  await button(page, 'Back').click()
  await expect.poll(async () => (await kept(w))?.step).toBe('catch_up')
  await page.getByRole('link', { name: 'Import a bank file' }).click()
  await expect(heading(page, 'Import a bank file')).toBeFocused()
  await page.getByRole('link', { name: 'Back to your check-in' }).click()
  await reaches(page, TITLES.catchUp)
})

test('going straight to import from the first step has a way back, and keeps what was ticked', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await w.account('Rainy day', 'savings', usd(200))
  await clock.to('2027-01-10T18:00:00Z', w)
  await signIn(page)
  await openCheckin(page)
  await reaches(page, TITLES.catchUp)
  const ticks = page.getByRole('checkbox', { name: /matches my bank/i })
  await ticks.first().check()
  await page.getByRole('link', { name: 'Import a bank file' }).click()
  await expect(heading(page, 'Import a bank file')).toBeFocused()
  await page.getByRole('link', { name: 'Back to your check-in' }).click()
  await reaches(page, TITLES.catchUp)
  await expect(ticks.first()).toBeChecked()
  await expect(ticks.nth(1)).not.toBeChecked()
  // The same after a reload over there, which is how a new version arrives.
  await page.getByRole('link', { name: 'Import a bank file' }).click()
  await expect(heading(page, 'Import a bank file')).toBeFocused()
  await page.reload()
  await page.getByRole('link', { name: 'Back to your check-in' }).click()
  await reaches(page, TITLES.catchUp)
  await expect(ticks.first()).toBeChecked()
})

test('a corrected card balance is said as money owed', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person }, { card: true })
  await clock.to('2027-01-10T18:00:00Z', w)
  await signIn(page)
  await openCheckin(page)
  await button(page, "It's different: Visa").click()
  await page.getByLabel('What do you owe now?').fill('1900')
  await button(page, 'Save balance').click()
  await expect(page.getByRole('status').filter({ hasText: 'You owe $1,900 on Visa now.' })).toBeVisible()
  await expect(page.getByText('-$1,900')).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: '\u2212$1,900' })).toHaveCount(0)
})

test('an app left open on a finished check-in offers the next one once it is due', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-10T18:00:00Z', w)
  await signIn(page)
  await openCheckin(page)
  await next(page)
  await reaches(page, TITLES.promise)
  await page.getByRole('radio', { name: 'No promise this week' }).check()
  await button(page, 'Finish check-in').click()
  await reaches(page, TITLES.done)
  await expect(button(page, 'Start it')).toHaveCount(0)
  await clock.to('2027-01-17T18:00:00Z', w)
  await comeBack(page)
  const ready = page.getByRole('region', { name: 'A new check-in' })
  await expect(ready).toContainText('Your next check-in is ready')
  const widthOf = async (name: string) => (await page.getByRole('region', { name, exact: true }).boundingBox())!.width
  expect(await widthOf('A new check-in')).toBe(await widthOf('Next check-in'))
  expect(await faults(page)).toEqual([])
  await button(page, 'Start it').click()
  await reaches(page, TITLES.catchUp)
  await next(page)
  await page.getByRole('radio', { name: 'No promise this week' }).check()
  await button(page, 'Finish check-in').click()
  await reaches(page, TITLES.done)
  expect((await loadCheckins(w.db)).map((c) => c.dueDate).toSorted()).toEqual(['2027-01-03', '2027-01-10', '2027-01-17'])
})

test('it opens on the person’s own day, not the one it is in UTC', async ({ page, backend, person, clock }) => {
  const w = await promised({ backend, person }, DINING_80)
  // Saturday 11:30 at night in Chicago, already Sunday in UTC.
  await clock.to('2027-01-10T05:30:00Z', w)
  expect(w.today).toBe('2027-01-09')
  await spend(w, 79)
  await signIn(page)
  await expect(page.getByRole('link', { name: /^Next check-in/ })).toContainText('Sunday, Jan 10')
  // Sunday 11:30 at night in Chicago, already Monday in UTC.
  await clock.to('2027-01-11T05:30:00Z', w)
  expect(w.today).toBe('2027-01-10')
  await spend(w, 50)
  await page.reload()
  await openCheckin(page)
  await next(page)
  // Saturday night's spending is in last week, and Sunday night's isn't.
  await expect(promiseEnd(page)).toContainText('Kept: $79 of $80')
  await next(page)
  await page.getByRole('radio', { name: 'No promise this week' }).check()
  await button(page, 'Finish check-in').click()
  await reaches(page, TITLES.done)
  expect(await kept(w)).toMatchObject({ finishedOn: '2027-01-10' })
})

for (const [name, from, to] of [
  // Clocks go forward on Mar 14, 2027, and back on Nov 7. The promise is made just after midnight and judged late that night.
  ['forward', '2027-03-14T06:30:00Z', '2027-03-22T04:30:00Z'],
  ['back', '2027-11-07T05:30:00Z', '2027-11-15T05:30:00Z'],
] as const) {
  test(`a week when the clocks go ${name} is still seven days`, async ({ page, backend, person, clock }) => {
    const w = new World({ backend, person })
    await clock.to(from, w)
    const made = w.today
    expect(dayOfWeek(made)).toBe(0)
    await w.account('Everyday', 'checking', usd(1000))
    await w.job('Dining', 'spending', {}, usd(400))
    await w.job('Rent', 'bill', {}, usd(600))
    await saveProfile(w.db, person.sub, { timezone: 'America/Chicago', checkinDay: 0 })
    await finish(w, { next: DINING_80(w) })
    await spend(w, 40)
    const last = new Date(to)
    last.setUTCDate(last.getUTCDate() - 1)
    await clock.to(last.toISOString(), w)
    expect(w.today).toBe(addDays(made, 6))
    await spend(w, 39)
    await clock.to(to, w)
    expect(w.today).toBe(addDays(made, 7))
    await spend(w, 30)
    await signIn(page)
    await openCheckin(page)
    await next(page)
    await expect(promiseEnd(page)).toContainText('Kept: $79 of $80')
    await expect(promiseEnd(page)).toContainText(`${formatDay(made, w.today)} to ${formatDay(addDays(made, 6), w.today)}`)
  })
}

test('one with nothing to do is two screens, and no promise is fine', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-10T18:00:00Z', w)
  await signIn(page)
  await openCheckin(page)
  await next(page)
  await page.getByRole('radio', { name: 'No promise this week' }).check()
  await button(page, 'Finish check-in').click()
  await reaches(page, TITLES.done)
  await expect(page.getByText('No promise this week.')).toBeVisible()
  expect(await promises(w)).toEqual([])
})

test('it can be done early, but never weeks ahead', async ({ page, backend, person, clock }, info) => {
  const w = await world({ backend, person })
  await signIn(page)
  await page.getByRole('link', { name: /^Next check-in/ }).click()
  await reaches(page, 'Your next check-in is Sunday, Jan 10')
  await expect(button(page, 'Do it now instead')).toHaveCount(0)
  await clock.to('2027-01-08T18:00:00Z', w)
  await page.reload()
  const now = (await button(page, 'Do it now instead').boundingBox())!
  const whole = (await page.locator('main .setup-top').boundingBox())!
  // As wide as the page on a phone, like every other button that ends one.
  if (info.project.name === 'phone') expect(now.width).toBe(whole.width)
  else expect(now.width).toBeLessThan(whole.width / 2)
  await button(page, 'Do it now instead').click()
  await reaches(page, TITLES.catchUp)
  await next(page)
  await page.getByRole('radio', { name: 'No promise this week' }).check()
  await button(page, 'Finish check-in').click()
  await reaches(page, TITLES.done)
  await expect(page.getByRole('region', { name: 'Next check-in' })).toContainText('Sunday, Jan 17')
})

test('the calendar file repeats weekly on the day, and the day can be changed', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-05T18:00:00Z', w)
  await signIn(page)
  await page.getByRole('link', { name: 'Settings' }).first().click()
  const file = async (name: string) => {
    const [download] = await Promise.all([page.waitForEvent('download'), button(page, name).click()])
    expect(download.suggestedFilename()).toBe('check-in.ics')
    return readFileSync(await download.path(), 'utf8')
  }
  const sunday = await file('Add a Sunday reminder to your calendar')
  expect(sunday).toContain('DTSTART;VALUE=DATE:20270110\r\n')
  expect(sunday).toContain('RRULE:FREQ=WEEKLY;BYDAY=SU\r\n')
  for (const secret of ['Dining', 'Rent', 'Everyday', '$']) expect(sunday).not.toContain(secret)
  await expect(page.getByText(/^Open the file/)).toBeVisible()

  await page.getByRole('radio', { name: 'Thursday' }).check()
  await expect(page.getByText('Your next check-in is Thursday, Jan 7.')).toBeVisible()
  await button(page, 'Save day').click()
  await expect(page.getByText(/^Saved\. If you use the calendar reminder/)).toBeVisible()
  expect(await file('Add a Thursday reminder to your calendar')).toContain('RRULE:FREQ=WEEKLY;BYDAY=TH\r\n')
  expect(await faults(page)).toEqual([])
})

test('a purchase entered late changes the number, not the result, and Home says so', async ({ page, backend, person, clock }) => {
  const w = await promised({ backend, person }, DINING_80)
  await clock.to('2027-01-06T18:00:00Z', w)
  await spend(w, 79)
  await clock.to('2027-01-10T18:00:00Z', w)
  const [last] = await promises(w)
  await finish(w, { settled: { promiseId: last!.id, result: 'kept', actual: usd(79), decidedBy: 'app', mark: await loadMark(w.db) } })
  await signIn(page)
  await expect(page.getByText('Net worth')).toBeVisible()
  await expect(page.getByRole('note')).toHaveCount(0)
  w.today = '2027-01-08'
  await spend(w, 16)
  await comeBack(page)
  await expect(page.getByRole('note')).toContainText("was settled at $79. With what has been added since, it comes to $95. The result stays as it was.")
  await expect(page.getByRole('note')).toContainText('Your promise from Jan 3, Dining under $80,')
  expect(await promises(w)).toMatchObject([{ result: 'kept', actual: usd(79) }])
})

/** Finishes the Jan 10 check-in elsewhere, with this result for the promise that was open. */
const settle = async (w: World, result: 'kept' | 'missed', actual: Cents, next: FinishCheckin['next']) =>
  finish(w, { settled: { promiseId: (await promises(w)).find((p) => p.result === 'open')!.id, result, actual, decidedBy: 'app', mark: await loadMark(w.db) }, next })

test('that note goes a week after the check-in, when it is old news', async ({ page, backend, person, clock }) => {
  const w = await promised({ backend, person }, DINING_80)
  await clock.to('2027-01-10T18:00:00Z', w)
  await settle(w, 'kept', 0, null)
  w.today = '2027-01-08'
  await spend(w, 95)
  await clock.to('2027-01-17T18:00:00Z', w)
  await signIn(page)
  await expect(page.getByRole('note')).toContainText('it comes to $95')
  await clock.to('2027-01-18T18:00:00Z', w)
  await page.reload()
  await expect(page.getByText('Net worth')).toBeVisible()
  await expect(page.getByRole('note')).toHaveCount(0)
})

for (const covers of [true, false]) {
  test(`a debt payment made after the check-in counts for ${covers ? 'the new promise only' : 'the old one when there is no new one'}`, async ({ page, backend, person, clock }) => {
    const pay = (w: World): FinishCheckin['next'] => ({ kind: 'pay_debt', targetId: w.accounts.Visa!, amount: usd(150), text: '$150 to Visa', payTold: usd(150) })
    const w = await promised({ backend, person }, pay, { card: true })
    await clock.to('2027-01-10T18:00:00Z', w)
    await settle(w, 'missed', 0, covers ? pay(w) : null)
    await clock.to('2027-01-10T21:00:00Z', w)
    await saveTransfer(w.db, {
      fromAccountId: w.accounts.Everyday!, toAccountId: w.accounts.Visa!, amount: usd(150), inDebtPortion: usd(150), date: w.today, description: 'Payment', key: crypto.randomUUID(),
    })
    await signIn(page)
    await expect(page.getByText('Net worth')).toBeVisible()
    if (covers) {
      await expect(page.getByRole('region', { name: "This week's promise" })).toContainText('$150 paid')
      await expect(page.getByRole('note')).toHaveCount(0)
    } else await expect(page.getByRole('note')).toContainText('it comes to $150')
  })
}

test('money moved back out after the check-in is mentioned', async ({ page, backend, person, clock }) => {
  const w = await promised({ backend, person }, (w) => ({ kind: 'save', targetId: w.jobs.Rent!, amount: usd(50), text: '$50 to Rent', payTold: null }))
  await clock.to('2027-01-06T18:00:00Z', w)
  await w.assign('Dining', 'Rent', usd(50))
  await clock.to('2027-01-10T18:00:00Z', w)
  await settle(w, 'kept', usd(50), null)
  await clock.to('2027-01-10T19:00:00Z', w)
  await w.assign('Rent', 'Dining', usd(30))
  await signIn(page)
  await expect(page.getByRole('note')).toContainText('was settled at $50. With what has been moved out since, it comes to $20.')
})

test('an archived job that is overspent can be brought back and covered', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-10T18:00:00Z', w)
  await w.job('Fun', 'spending')
  await w.spend('Fun', usd(38))
  await updateJob(w.db, w.jobs.Fun!, { archived: true }, { today: w.today })
  await signIn(page)
  await openCheckin(page)
  await next(page)
  await reaches(page, TITLES.cover)
  await expect(page.getByText("It's archived, so bring it back to cover it.")).toBeVisible()
  await expect(button(page, 'Cover it: Fun')).toHaveCount(0)
  expect(await faults(page)).toEqual([])
  await button(page, 'Bring it back: Fun').click()
  await expect(button(page, 'Cover it: Fun')).toBeFocused()
  await button(page, 'Cover it: Fun').click()
  await button(page, 'Move money').click()
  await expect(page.getByText('Nothing is overspent now.')).toBeVisible()
  expect((await w.find('Fun')).archived).toBe(false)
})

test('changing the day part way through a check-in says first what is lost', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-10T18:00:00Z', w)
  await signIn(page)
  await page.getByRole('link', { name: 'Settings' }).first().click()
  const warning = page.getByText(/^You're part way through a check-in/)
  await page.getByRole('radio', { name: 'Thursday' }).check()
  await expect(page.getByText(/^Your (next )?check-in is/)).toBeVisible()
  await expect(warning).toHaveCount(0)
  await saveCheckinPlace(w.db, { dueDate: '2027-01-10', step: 'make_promise' })
  await comeBack(page)
  await expect(warning).toBeVisible()
  await expect(warning).toContainText('your place and your answer about the last promise')
  await page.getByRole('radio', { name: 'Sunday' }).check()
  await expect(warning).toHaveCount(0)
})

test('a result that can\u2019t be checked is not saved, and says so', async ({ page, backend, person, clock, network }) => {
  const w = await promised({ backend, person }, DINING_80)
  await clock.to('2027-01-10T18:00:00Z', w)
  await toReview(page)
  await next(page)
  await page.getByRole('radio', { name: 'No promise this week' }).check()
  network.fail('POST', '/rpc/ledger_mark')
  await button(page, 'Finish check-in').click()
  await expect(page.getByRole('alert')).toContainText('Nothing was saved.')
  expect(await promises(w)).toMatchObject([{ result: 'open' }])
  await expect(page.getByRole('radio', { name: 'No promise this week' })).toBeChecked()
  await button(page, 'Finish check-in').click()
  await reaches(page, TITLES.done)
})

test.describe('in Tokyo, where the day comes before it does in UTC', () => {
  const TOKYO = 'Asia/Tokyo'
  test.use({ timezoneId: TOKYO })
  test('a check-in opens on the person\u2019s own Sunday, and their week ends on their own Saturday', async ({ page, backend, person, clock }) => {
    const w = new World({ backend, person })
    // Eight on Sunday morning there, still Saturday in UTC.
    await clock.to('2027-01-02T23:00:00Z', w, TOKYO)
    expect(w.today).toBe('2027-01-03')
    await w.account('Everyday', 'checking', usd(1000))
    await w.job('Dining', 'spending', {}, usd(1000))
    await saveProfile(w.db, person.sub, { timezone: TOKYO, checkinDay: 0 })
    await finish(w, { next: DINING_80(w) })
    await spend(w, 40)
    // Half past eleven on Saturday night there.
    await clock.to('2027-01-09T14:30:00Z', w, TOKYO)
    expect(w.today).toBe('2027-01-09')
    await spend(w, 39)
    await signIn(page)
    await expect(page.getByRole('link', { name: /^Next check-in/ })).toContainText('Sunday, Jan 10')
    // Seven on Sunday morning, still Saturday in UTC.
    await clock.to('2027-01-09T22:00:00Z', w, TOKYO)
    expect(w.today).toBe('2027-01-10')
    await spend(w, 30)
    await page.reload()
    await openCheckin(page)
    await next(page)
    await expect(promiseEnd(page)).toContainText('Kept: $79 of $80')
    await expect(promiseEnd(page)).toContainText('Jan 3 to Jan 9')
    await next(page)
    await page.getByRole('radio', { name: 'No promise this week' }).check()
    await button(page, 'Finish check-in').click()
    await reaches(page, TITLES.done)
    await expect(page.getByRole('region', { name: 'Next check-in' })).toContainText('Sunday, Jan 17')
    expect(await promises(w)).toMatchObject([{ result: 'kept', actual: usd(79), madeOn: '2027-01-03' }])
    expect(await kept(w)).toMatchObject({ finishedOn: '2027-01-10' })
  })
})
