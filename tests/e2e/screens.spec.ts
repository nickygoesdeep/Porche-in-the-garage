import type { Page } from '@playwright/test'
import { DAY0, test } from './clock.js'
import { faint, faults } from './faults.js'
import { expect, signIn } from './fixtures.js'
import { usd, World, type Where } from './world.js'

/** Someone with something on every screen, and a check-in due. */
async function world(where: Where): Promise<World> {
  const w = new World(where)
  w.today = DAY0
  await w.account('Everyday', 'checking', usd(12345.67))
  await w.account('Visa Signature Rewards', 'card', usd(-2000), usd(1500))
  await w.account('Car loan', 'loan', usd(-9000))
  await w.job('Rent or mortgage', 'bill', { target: usd(1400), dueDate: '2027-01-20', repeat: 'monthly' }, usd(700))
  await w.job('Groceries', 'spending', { target: usd(480) }, usd(300))
  await w.job('Emergency fund', 'goal', { target: usd(10000) }, usd(2500))
  await w.spend('Groceries', usd(340))
  await w.spend(null, usd(12))
  await w.ready()
  return w
}

const SCREENS = ['/', '/give', '/jobs', '/activity', '/activity/import', '/activity/check', '/activity/imports', '/activity/rules', '/accounts', '/settings', '/check-in']

const open = async (page: Page) => {
  await signIn(page)
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
}
/** Every main screen in turn, once it has something on it. */
async function visit(page: Page, w: World, look: (path: string) => Promise<void>) {
  for (const path of [...SCREENS, `/jobs/${w.jobs.Groceries!}`, `/activity/${(await w.load()).txns[0]!.id}`]) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await look(path)
  }
}
const noFaults = async (page: Page, w: World) => {
  const all: Record<string, string[]> = {}
  await open(page)
  await visit(page, w, async (path) => {
    const found = await faults(page)
    if (found.length > 0) all[path] = found
  })
  expect(all).toEqual({})
}

test('every main screen can be read in the dark', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-10T18:00:00Z', w)
  await page.emulateMedia({ colorScheme: 'dark' })
  const all: Record<string, string[]> = {}
  await open(page)
  await visit(page, w, async (path) => {
    const found = [...(await faults(page)), ...(await faint(page))]
    if (found.length > 0) all[path] = found
  })
  expect(all).toEqual({})
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(18, 22, 21)')
})

test('every main screen fits a screen 320 wide', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-10T18:00:00Z', w)
  await page.setViewportSize({ width: 320, height: 640 })
  await noFaults(page, w)
})

test('every main screen fits, and grows, when the browser is set to text twice the size', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-10T18:00:00Z', w)
  const browser = await page.context().newCDPSession(page)
  await browser.send('Page.setFontSizes', { fontSizes: { standard: 32 } })
  await noFaults(page, w)
  expect(await page.evaluate(() => getComputedStyle(document.body).fontSize)).toBe('32px')
})

test('words are not cut in two on a wide screen with text twice the size either', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-10T18:00:00Z', w)
  const browser = await page.context().newCDPSession(page)
  await browser.send('Page.setFontSizes', { fontSizes: { standard: 32 } })
  // Wide enough for the job rows on Home beside the side column, at this size of text too.
  await page.setViewportSize({ width: 1800, height: 900 })
  await noFaults(page, w)
})

test('the job rows on Home cut no word in two at the narrowest they are shown', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-10T18:00:00Z', w)
  await page.setViewportSize({ width: 900, height: 800 })
  await noFaults(page, w)
})

/** Checked at every width of the design with text twice the size, too. */
const redrawn: ((w: World) => string)[] = [() => '/', () => '/give', () => '/jobs', (w) => `/jobs/${w.jobs.Groceries!}`, (w) => `/jobs/${w.jobs['Rent or mortgage']!}`]

for (const width of [320, 900, 1280]) {
  test(`the redrawn screens fit ${width} wide with text twice the size`, async ({ page, backend, person, clock }) => {
    const w = await world({ backend, person })
    await clock.to('2027-01-10T18:00:00Z', w)
    await page.setViewportSize({ width, height: 844 })
    const browser = await page.context().newCDPSession(page)
    await browser.send('Page.setFontSizes', { fontSizes: { standard: 32 } })
    await open(page)
    for (const path of redrawn.map((of) => of(w))) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      expect(await faults(page), path).toEqual([])
    }
  })
}

test('nothing moves on any main screen for someone who asked for less motion', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-10T18:00:00Z', w)
  const moving = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('*')].flatMap((e) => {
        const { transitionDuration, animationName, animationDuration, scrollBehavior } = getComputedStyle(e)
        const lasts = (durations: string) => durations.split(',').some((d) => parseFloat(d) > 0)
        return lasts(transitionDuration) || (animationName !== 'none' && lasts(animationDuration)) || scrollBehavior === 'smooth' ? [e.className.toString()] : []
      }),
    )
  await open(page)
  await expect(page.locator('.block').first()).toBeVisible()
  // So that the test would notice.
  expect(await moving()).not.toEqual([])
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await visit(page, w, async (path) => expect(await moving(), path).toEqual([]))
})

test('a choice too long for its box can be read whole under it', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await w.job('Emergency fund for the whole of my family', 'goal', { target: usd(10000) }, usd(6200))
  await clock.to('2027-01-10T18:00:00Z', w)
  await page.setViewportSize({ width: 320, height: 640 })
  const browser = await page.context().newCDPSession(page)
  await browser.send('Page.setFontSizes', { fontSizes: { standard: 32 } })
  await open(page)
  await page.goto('/give')
  const from = page.getByLabel('From', { exact: true })
  const whole = page.locator('.field', { has: from }).locator('.hint')
  await from.selectOption({ label: 'Emergency fund for the whole of my family ($6,200)' })
  await expect(whole).toBeVisible()
  await expect(whole).toHaveText('Emergency fund for the whole of my family ($6,200)')
  await browser.send('Page.setFontSizes', { fontSizes: { standard: 16 } })
  await page.setViewportSize({ width: 1280, height: 844 })
  await from.selectOption('free')
  await expect(whole).toHaveCount(0)
})
