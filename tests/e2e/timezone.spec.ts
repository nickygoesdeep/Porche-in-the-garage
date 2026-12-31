import type { Page } from '@playwright/test'
import { accountBalance } from '../../core/src/ledger.js'
import { loadMark, saveCheckinPlace } from '../../data/checkins.js'
import { loadCheckins, loadProfile, saveProfile } from '../../data/profile.js'
import { loadPromises } from '../../data/promises.js'
import { finishCheckin } from '../../data/writes.js'
import { DAY0, test } from './clock.js'
import { faults } from './faults.js'
import { expect, heading, notices, signIn } from './fixtures.js'
import { usd, World, type Where } from './world.js'

const TOKYO = 'Asia/Tokyo'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const card = (page: Page) => page.getByRole('region', { name: 'Your timezone' })
const notice = (page: Page) => notices(page).getByText('Your days here follow')
const USE = "Use this device's timezone"

const home = (page: Page) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' })

/** This device has no room to note which timezone they chose to keep. */
const refuseToKeep = (page: Page) =>
  page.addInitScript(() => {
    const keep = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'kept-timezone') throw new DOMException('no room', 'QuotaExceededError')
      keep.call(this, key, value)
    }
  })

async function open(page: Page, path: string) {
  await signIn(page)
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  await page.goto(path)
}

/** Set up on `today` in `timezone`, with a finished check-in and a promise made that day. */
async function living({ backend, person }: Where, timezone: string, today = DAY0): Promise<World> {
  const w = new World({ backend, person })
  w.today = today
  await w.account('Everyday', 'checking', usd(1000), 0, today)
  await w.account('Car loan', 'loan', usd(-9000), 0, today)
  await w.job('Dining', 'spending', { target: usd(400) }, usd(400))
  await w.job('Rent', 'bill', { target: usd(600), dueDate: today, repeat: 'monthly' }, usd(600))
  await saveProfile(w.db, person.sub, { timezone, checkinDay: 0 })
  const next = { kind: 'limit' as const, targetId: w.jobs.Dining!, amount: usd(80), text: 'Dining under $80', payTold: null }
  await finishCheckin(w.db, { dueDate: today, finishedOn: today, settled: null, next, key: crypto.randomUUID() })
  return w
}
const stored = async (w: World) => ({ checkins: await loadCheckins(w.db), promises: await loadPromises(w.db), ledger: await w.load() })

test.describe('a device where the days differ from the ones they follow', () => {
  test('says so once, changes nothing by itself, and is not asked about again', async ({ page, backend, person, clock }) => {
    const w = await living({ backend, person }, TOKYO)
    await clock.to('2027-01-04T18:00:00Z')
    await signIn(page)
    await expect(notice(page)).toContainText('follow Tokyo time, but this device is on Chicago time')
    expect(await faults(page)).toEqual([])
    expect((await loadProfile(w.db))!.timezone).toBe(TOKYO)
    await button(page, 'Keep Tokyo').click()
    await expect(notice(page)).toHaveCount(0)
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
    await page.reload()
    await expect(heading(page, 'All your money has a job')).toBeVisible()
    await expect(notice(page)).toHaveCount(0)
    // It can still be changed.
    await page.goto('/settings')
    await expect(card(page)).toContainText('Your days follow Tokyo time')
    await expect(button(page, USE)).toBeVisible()
    expect((await loadProfile(w.db))!.timezone).toBe(TOKYO)
  })

  test('is asked about in one run of words, with both answers in a row under it', async ({ page, backend, person, clock }) => {
    await living({ backend, person }, TOKYO)
    await clock.to('2027-01-04T18:00:00Z')
    await signIn(page)
    await expect(notices(page).locator('.notice p')).toHaveText(["Your days here follow Tokyo time, but this device is on Chicago time. On Chicago time it's Monday, Jan 4."])
    const wordsOf = (name: string) =>
      button(page, name).evaluate((e) => {
        const range = document.createRange()
        range.selectNodeContents(e)
        const { left, right, top } = range.getBoundingClientRect()
        return { left, right, top }
      })
    const [use, keep] = [await wordsOf(USE), await wordsOf('Keep Tokyo')]
    expect(keep.top).toBe(use.top)
    expect(keep.left - use.right).toBeCloseTo(16, 0)
    // They start under the words, and end inside the panel's own space.
    const box = (await notices(page).locator('.notice p').boundingBox())!
    expect(use.left).toBeCloseTo(box.x, 0)
    expect(keep.right).toBeLessThanOrEqual(box.x + box.width + 1)
    // There is room for both even on a device that gives every letter a whole number of pixels.
    const row = await notices(page).locator('.notice-actions').evaluate((e) => {
      const buttons = [...e.children].map((b) => b.getBoundingClientRect())
      const whole = [...e.children].map((b) => {
        const pen = document.createElement('canvas').getContext('2d')!
        const { fontWeight, fontSize, fontFamily } = getComputedStyle(b)
        pen.font = `${fontWeight} ${fontSize} ${fontFamily}`
        const words = b.textContent!
        return Math.max(0, [...words].reduce((sum, letter) => sum + Math.round(pen.measureText(letter).width), 0) - pen.measureText(words).width)
      })
      return { room: e.getBoundingClientRect().width, needed: [...buttons.map((b) => b.width), ...whole].reduce((sum, n) => sum + n, 0) }
    })
    expect(row.needed).toBeLessThanOrEqual(row.room)
  })

  test('is not asked about on the next screen when this device refuses to note the answer', async ({ page, backend, person, clock }) => {
    await living({ backend, person }, TOKYO)
    await clock.to('2027-01-04T18:00:00Z')
    await refuseToKeep(page)
    await signIn(page)
    await button(page, 'Keep Tokyo').click()
    await expect(notice(page)).toHaveCount(0)
    const go = async (name: string) => {
      await page.getByRole('navigation').getByRole('link', { name }).click()
      await expect(page.getByRole('navigation').getByRole('link', { name })).toHaveAttribute('aria-current', 'page')
    }
    await go('Jobs')
    await expect(notice(page)).toHaveCount(0)
    await go('Home')
    await expect(notice(page)).toHaveCount(0)
  })

  test('is not asked about after choosing in Settings, when this device refuses to note that', async ({ page, backend, person, clock }) => {
    await living({ backend, person }, TOKYO)
    await clock.to('2027-01-04T18:00:00Z')
    await refuseToKeep(page)
    await open(page, '/settings')
    await page.getByLabel('Timezone', { exact: true }).selectOption({ label: 'Honolulu' })
    await button(page, 'Save timezone').click()
    await expect(card(page).getByRole('status')).toHaveText('Your days now follow Honolulu time.')
    await home(page).click()
    await expect(heading(page, 'All your money has a job')).toBeVisible()
    await expect(notice(page)).toHaveCount(0)
  })

  test('is forgotten at sign-out', async ({ page, backend, person, clock }) => {
    await living({ backend, person }, TOKYO)
    await clock.to('2027-01-04T18:00:00Z')
    await signIn(page)
    await button(page, 'Keep Tokyo').click()
    await page.goto('/settings')
    await button(page, 'Sign out').click()
    await expect(heading(page, 'Know what your money is for')).toBeVisible()
    expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0)
  })

  test('has no time in the notice, which would be read out again as it changes', async ({ page, backend, person, clock }) => {
    await living({ backend, person }, TOKYO)
    await clock.to('2027-01-04T18:00:00Z')
    await signIn(page)
    await expect(notices(page)).toContainText("On Chicago time it's Monday, Jan 4.")
    await expect(notices(page)).not.toContainText(/\d:\d\d/)
  })

  test('leaves no answer behind when they sign out in another tab before it is saved', async ({ page, backend, person, clock, network }) => {
    const w = await living({ backend, person }, TOKYO)
    await clock.to('2027-01-04T18:00:00Z')
    await signIn(page)
    const release = network.hold('/profiles', 'PATCH')
    await button(page, USE).click()
    const other = await page.context().newPage()
    await other.goto('/settings')
    await button(other, 'Sign out').click()
    await expect(heading(page, 'Know what your money is for')).toBeVisible()
    release('sent')
    await expect.poll(async () => (await loadProfile(w.db))!.timezone).toBe('America/Chicago')
    // Long enough for the page to hear that, and to act on it if it was going to.
    await page.waitForTimeout(500)
    expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([])
  })

  test('is taken up from the notice, which says it was, and the next day keeps to it', async ({ page, backend, person, clock }) => {
    const w = await living({ backend, person }, TOKYO)
    const before = await stored(w)
    // Eight on Monday morning in Tokyo, and still Sunday in Chicago.
    await clock.to('2027-01-03T23:00:00Z')
    await signIn(page)
    await button(page, USE).click()
    await expect(notices(page).getByText('Your days now follow Chicago time.')).toBeVisible()
    await expect(notice(page)).toHaveCount(0)
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
    expect(await loadProfile(w.db)).toMatchObject({ timezone: 'America/Chicago', checkinDay: 0 })
    expect(await stored(w)).toEqual(before)
  })

  test('says why when it could not be saved', async ({ page, backend, person, clock, network }) => {
    const w = await living({ backend, person }, TOKYO)
    await clock.to('2027-01-04T18:00:00Z')
    await signIn(page)
    network.fail('PATCH', '/profiles')
    await button(page, USE).click()
    await expect(page.getByRole('alert')).toContainText("couldn't confirm")
    await expect(notice(page)).toBeVisible()
    expect((await loadProfile(w.db))!.timezone).toBe(TOKYO)
  })
})

test('a timezone with the same clock is not worth asking about', async ({ page, backend, person, clock }) => {
  await living({ backend, person }, 'America/Menominee')
  await clock.to('2027-01-04T18:00:00Z')
  await signIn(page)
  await expect(heading(page, 'All your money has a job')).toBeVisible()
  await expect(notice(page)).toHaveCount(0)
})

test('today going back a day leaves everything done "tomorrow" as it was, and balances can still be put right', async ({ page, backend, person, clock }) => {
  // Two on Monday morning in Tokyo, where all of this was done, and eleven on Sunday morning in Chicago.
  await clock.to('2027-01-03T17:00:00Z')
  const w = await living({ backend, person }, TOKYO, '2027-01-04')
  const before = await stored(w)
  await open(page, '/settings')
  await expect(card(page)).toContainText("On Chicago time it's Sunday, Jan 3, 11:00 AM. Today would become that day.")
  await page.getByLabel('Timezone', { exact: true }).selectOption({ label: 'Honolulu' })
  await expect(card(page)).toContainText("On Honolulu time it's Sunday, Jan 3, 7:00 AM.")
  await button(page, 'Save timezone').click()
  await expect(card(page).getByRole('status')).toHaveText('Your days now follow Honolulu time.')
  await expect(card(page)).toContainText("Your days follow Honolulu time, where it's Sunday, Jan 3")
  expect(await loadProfile(w.db)).toMatchObject({ timezone: 'Pacific/Honolulu' })
  expect(await stored(w)).toEqual(before)
  // They have just chosen, so nothing asks about this device's.
  await home(page).click()
  await expect(heading(page, 'All your money has a job')).toBeVisible()
  await expect(notice(page)).toHaveCount(0)

  // The check-in finished "tomorrow" stays done, its promise is still open, and the bill due then isn't late.
  await expect(page.getByRole('link', { name: /^Next check-in/ })).toContainText('Sunday, Jan 10')
  await expect(page.getByText('Dining under $80')).toBeVisible()
  await expect(page.getByText(/overdue|late/i)).toHaveCount(0)

  // Both accounts start on what is now tomorrow.
  await page.getByRole('link', { name: 'Accounts' }).click()
  for (const [name, amount] of [['Everyday', '950'], ['Car loan', '8800']] as const) {
    await button(page, `Change ${name}`).click()
    const row = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name, exact: true }) })
    await row.getByLabel(/now\?$/).fill(amount)
    await row.getByRole('button', { name: 'Save balance' }).click()
    await expect(row.locator('.amount')).toContainText(amount === '950' ? '$950' : '$8,800')
    await button(page, `Close ${name}`).click()
  }
  const now = await w.load()
  expect([accountBalance(now, w.accounts.Everyday!), accountBalance(now, w.accounts['Car loan']!)]).toEqual([usd(950), usd(-8800)])
})

test('today going on a day opens a check-in that is due there, at the place it was left', async ({ page, backend, person, clock }) => {
  await clock.to('2026-12-27T18:00:00Z')
  const w = await living({ backend, person }, 'America/Chicago', '2026-12-27')
  // Left part way through this Sunday's, on Saturday. Late on Saturday in Chicago is Sunday in Tokyo.
  await clock.to('2027-01-03T03:00:00Z')
  await saveCheckinPlace(w.db, { dueDate: '2027-01-03', step: 'review_promise' })
  await open(page, '/settings')
  await page.getByLabel('Timezone', { exact: true }).selectOption({ label: 'Tokyo' })
  await expect(card(page)).toContainText('Your check-in would be ready now.')
  await expect(card(page).getByText(/^You're part way through/)).toHaveCount(0)
  await button(page, 'Save timezone').click()
  await expect(card(page).getByRole('status')).toHaveText('Your days now follow Tokyo time.')
  await page.goto('/check-in')
  await expect(heading(page, 'How did your promise go?')).toBeVisible()
})

test('money put toward a promise on what is now tomorrow is counted in a check-in done today', async ({ page, backend, person, clock }) => {
  // Ten on a Sunday morning in Tokyo each time, and still Saturday evening in Chicago.
  await clock.to('2026-12-27T01:00:00Z')
  const w = await living({ backend, person }, TOKYO, '2026-12-27')
  await clock.to('2027-01-03T01:00:00Z', w, TOKYO)
  await w.job('Trip', 'goal', { target: usd(500) })
  const [last] = await loadPromises(w.db)
  const settled = { promiseId: last!.id, result: 'kept' as const, actual: 0, decidedBy: 'app' as const, mark: await loadMark(w.db) }
  const next = { kind: 'save' as const, targetId: w.jobs.Trip!, amount: usd(50), text: '$50 to Trip', payTold: null }
  await finishCheckin(w.db, { dueDate: DAY0, finishedOn: DAY0, settled, next, key: crypto.randomUUID() })
  await clock.to('2027-01-10T01:00:00Z', w, TOKYO)
  await w.assign('Dining', 'Trip', usd(50))

  await open(page, '/settings')
  await button(page, USE).click()
  await expect(card(page)).toContainText("where it's Saturday, Jan 9")
  await page.goto('/')
  await expect(page.getByRole('region', { name: "This week's promise" })).toContainText('$50 saved')

  // Their check-in day is Sunday, so this one is done a day early.
  await saveCheckinPlace(w.db, { dueDate: '2027-01-10', step: 'review_promise' })
  await page.goto('/check-in')
  await expect(heading(page, 'How did your promise go?')).toBeVisible()
  await expect(page.getByText('Kept: $50 of $50')).toBeVisible()
  await button(page, 'Continue').click()
  await page.getByRole('radio', { name: /^No promise/ }).check()
  await button(page, 'Finish check-in').click()
  await expect(heading(page, 'Your check-in is done')).toBeVisible()
  await expect(page.getByText('Kept: $50 of $50')).toBeVisible()
  expect((await loadPromises(w.db)).find((p) => p.kind === 'save')).toMatchObject({ result: 'kept', actual: usd(50), decidedBy: 'app' })
  await page.goto('/')
  await expect(page.getByText('The result stays as it was')).toHaveCount(0)
})
