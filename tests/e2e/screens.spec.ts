import type { Page } from '@playwright/test'
import { DAY0, test } from './clock.js'
import { faults } from './faults.js'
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
  await w.ready()
  return w
}

const SCREENS = ['/', '/give', '/jobs', '/activity', '/activity/import', '/activity/rules', '/accounts', '/settings', '/check-in']

const open = async (page: Page) => {
  await signIn(page)
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
}
/** Every main screen in turn, once it has something on it. */
async function visit(page: Page, w: World, look: (path: string) => Promise<void>) {
  for (const path of [...SCREENS, `/jobs/${w.jobs.Groceries!}`]) {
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

/** Words that can't be told from what is behind them: under 4.5:1, or 3:1 when they are large. */
const faint = (page: Page) =>
  page.evaluate(() => {
    const parts = (color: string) => (color.match(/[\d.]+/g) ?? []).map(Number)
    const light = (color: string) => {
      const [r, g, b] = parts(color).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number]
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const behind = (from: Element) => {
      for (let e: Element | null = from; e; e = e.parentElement) {
        const color = getComputedStyle(e).backgroundColor
        if (parts(color)[3] !== 0) return color
      }
      return 'rgb(255, 255, 255)'
    }
    const found: string[] = []
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const element = walker.currentNode.parentElement!
      // What can't be used is meant to look it, and a tile's level is behind its words without being around them.
      if (!walker.currentNode.textContent!.trim() || element.closest('.unseen, .tile, script, style, option, :disabled') || !element.checkVisibility()) continue
      const style = getComputedStyle(element)
      const [low, high] = [light(style.color), light(behind(element))].sort((a, b) => a - b) as [number, number]
      const size = parseFloat(style.fontSize)
      const needed = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5
      const ratio = (high + 0.05) / (low + 0.05)
      if (ratio < needed) found.push(`${ratio.toFixed(2)}: ${walker.currentNode.textContent}`)
    }
    return found
  })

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
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(16, 18, 41)')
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
  // Wide enough for the six job tiles on Home, at this size of text too.
  await page.setViewportSize({ width: 1800, height: 900 })
  await noFaults(page, w)
})

test('the job tiles on Home cut no word in two at the narrowest they are shown', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-10T18:00:00Z', w)
  await page.setViewportSize({ width: 900, height: 800 })
  await noFaults(page, w)
})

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
