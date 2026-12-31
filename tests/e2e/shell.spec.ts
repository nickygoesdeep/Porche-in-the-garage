import type { Page } from '@playwright/test'
import { faults } from './faults.js'
import { expect, signIn, test } from './fixtures.js'
import { difference } from './pixels.js'
import { usd, World, type Where } from './world.js'

const TEAL = 'rgb(29, 91, 99)'
const INK = 'rgb(27, 35, 33)'
const menu = (page: Page) => page.getByRole('navigation', { name: 'Main' })
const place = (page: Page, name: string) => menu(page).getByRole('link', { name })
const style = (page: Page, name: string) =>
  place(page, name).evaluate((e) => {
    const { color, fontWeight, backgroundColor, borderBottomColor } = getComputedStyle(e)
    return { color, fontWeight, backgroundColor, borderBottomColor }
  })

async function open(page: Page, where: Where, width: number, height = 844) {
  const w = new World(where)
  await w.account('Everyday', 'checking', usd(3000))
  // Enough to scroll.
  for (let i = 0; i < 24; i++) await w.job(`Bill ${i}`, 'bill', { target: usd(100) }, usd(50))
  await w.ready()
  await page.setViewportSize({ width, height })
  await page.emulateMedia({ colorScheme: 'light' })
  await signIn(page)
  await expect(menu(page)).toBeVisible()
}

test('a phone has four tabs along the bottom, and the selected one has no pill', async ({ page, backend, person }) => {
  await open(page, { backend, person }, 390)
  await expect(menu(page).getByRole('link')).toHaveText(['Home', 'Jobs', 'Activity', 'Accounts'])
  const bar = (await menu(page).boundingBox())!
  expect(bar.y + bar.height).toBeCloseTo(844, 0)
  expect(await style(page, 'Home')).toMatchObject({ color: TEAL, fontWeight: '600', backgroundColor: 'rgba(0, 0, 0, 0)' })
  expect((await style(page, 'Jobs')).fontWeight).toBe('400')
  await expect(place(page, 'Home')).toHaveAttribute('aria-current', 'page')
  await page.getByRole('main').evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  const last = await page.locator('.columns').evaluate((e) => e.getBoundingClientRect().bottom)
  expect(last).toBeLessThanOrEqual((await menu(page).boundingBox())!.y)
})

test('nothing reached by keyboard sits behind the tabs of a phone', async ({ page, backend, person }) => {
  await open(page, { backend, person }, 390, 400)
  await place(page, 'Jobs').click()
  await expect(page.getByRole('heading', { level: 1, name: 'Jobs' })).toBeFocused()
  const behind: string[] = []
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press('Tab')
    const bar = (await menu(page).boundingBox())!
    const { text, bottom } = await page.evaluate(() => ({
      text: document.activeElement!.textContent, bottom: document.activeElement!.getBoundingClientRect().bottom,
    }))
    if (bottom > bar.y) behind.push(`${text}: ${bottom} is past ${bar.y}`)
  }
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  expect(behind).toEqual([])
})

test('a desktop has a bar along the top with Settings at the right, and it stays in view', async ({ page, backend, person }) => {
  await open(page, { backend, person }, 1280, 600)
  await expect(menu(page)).toHaveCount(1)
  await expect(menu(page).getByRole('link')).toHaveText(['Home', 'Jobs', 'Activity', 'Accounts', 'Settings'])
  expect(await menu(page).boundingBox()).toMatchObject({ x: 0, y: 0, width: 1280 })
  const settings = (await place(page, 'Settings').boundingBox())!
  expect(settings.x + settings.width).toBeCloseTo(1240, 0)
  expect(await style(page, 'Home')).toMatchObject({ color: INK, fontWeight: '600', borderBottomColor: TEAL })
  expect((await style(page, 'Jobs')).borderBottomColor).toBe('rgba(0, 0, 0, 0)')
  expect(await page.getByRole('main').boundingBox()).toMatchObject({ x: 40, width: 1200 })
  await place(page, 'Jobs').click()
  await expect(page.getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible()
  expect(await page.evaluate(() => (window.scrollTo(0, 200), window.scrollY))).toBeGreaterThan(0)
  expect((await menu(page).boundingBox())!.y).toBe(0)
})

for (const [width, height] of [[1280, 180], [390, 400]] as const) {
  test(`nothing in a field shows through the bar at ${width} wide`, async ({ page, backend, person }) => {
    const w = new World({ backend, person })
    await w.account('Everyday', 'checking', usd(1000))
    const visa = await w.account('Visa', 'card', usd(-900), usd(900))
    await w.job('Visa debt', 'debt', { accountId: visa })
    await w.ready()
    // Short, so that both forms are long enough to scroll.
    await page.setViewportSize({ width, height })
    await signIn(page)
    await expect(menu(page)).toBeVisible()

    /** How much the bar changes when the field behind it is taken out of sight, of 255. */
    const shows = async (label: string) => {
      const box = page.locator('.box', { has: page.getByLabel(label, { exact: true }) })
      await expect(box).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      const clip = (await menu(page).boundingBox())!
      const off = async () => {
        const { y, height } = (await box.boundingBox())!
        return y + height / 2 - (clip.y + clip.height / 2)
      }
      await page.evaluate((by) => window.scrollBy(0, by), await off())
      // Of the page, because a picture of the bar alone scrolls the field away first.
      const behind = await page.screenshot({ clip })
      expect(Math.abs(await off()), `${label} is behind the bar`).toBeLessThan(2)
      await box.evaluate((e) => void (e.style.visibility = 'hidden'))
      return difference(page, behind, await page.screenshot({ clip }))
    }
    // The browser can round the edge of the bar differently by 1 from one picture to the next. No eye can see 2.
    const UNSEEN = 2
    await page.goto('/give')
    expect.soft(await shows('Amount'), 'the $ stays behind the bar').toBeLessThanOrEqual(UNSEEN)
    await page.goto(`/jobs/${w.jobs['Visa debt']!}`)
    await page.getByRole('button', { name: 'Edit' }).click()
    expect.soft(await shows('Interest rate'), 'the % stays behind the bar').toBeLessThanOrEqual(UNSEEN)
  })
}

for (const [width, side] of [[1280, 360], [1100, 360], [1099, 300], [900, 300]] as const) {
  test(`${width} wide has a side column of ${side}`, async ({ page, backend, person }) => {
    await open(page, { backend, person }, width)
    const [main, aside] = await page.locator('.columns > .column').evaluateAll((all) => all.map((e) => e.getBoundingClientRect().toJSON()))
    expect(aside.width).toBeCloseTo(side, 0)
    expect(aside.left - main.right).toBeCloseTo(16, 0)
  })
}

test('899 wide is still one column with tabs at the bottom', async ({ page, backend, person }) => {
  await open(page, { backend, person }, 899)
  await expect(page.locator('.columns > .column')).toHaveCount(1)
  await expect(menu(page).getByRole('link')).toHaveCount(4)
})

/** A phone held sideways: the page has the whole screen, and part of it lies under the camera and the round corners. */
test('nothing goes under the camera of a phone held sideways, and nothing moves without one', async ({ page, backend, person, context }) => {
  await page.goto('/')
  const device = await context.newCDPSession(page)
  const edges = (selector: string) =>
    page.locator(selector).first().evaluate((e) => {
      const { left, right } = e.getBoundingClientRect()
      const { paddingLeft, paddingRight } = getComputedStyle(e)
      return [left + parseFloat(paddingLeft), innerWidth - right + parseFloat(paddingRight)].map(Math.round)
    })
  const insets = (left: number, right: number) => device.send('Emulation.setSafeAreaInsetsOverride', { insets: { left, right, leftMax: left, rightMax: right } })
  const look = async (selector: string, narrow: number, wide: number) => {
    for (const [width, own] of [[844, narrow], [932, wide]] as const) {
      await page.setViewportSize({ width, height: 430 })
      await insets(0, 0)
      expect(await edges(selector), `${selector}, ${width} wide`).toEqual([own, own])
      await insets(59, 44)
      expect(await edges(selector), `${selector}, ${width} wide with a camera`).toEqual([59, 44])
    }
  }
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible()
  await look('.brand-top', 18, 24)
  await look('.landing', 18, 24)
  await insets(0, 0)
  await open(page, { backend, person }, 844)
  await look('nav', 6, 24)
  await look('main.page', 14, 24)
  // On a page wider than its content there is room enough already.
  await page.setViewportSize({ width: 1400, height: 844 })
  expect(await edges('main.page')).toEqual([100, 100])
  expect(await edges('nav')).toEqual([100, 100])
})

for (const width of [320, 390, 900, 1280]) {
  test(`every place can be pressed and read at ${width} wide, at both sizes of text`, async ({ page, backend, person }) => {
    await open(page, { backend, person }, width)
    expect(await faults(page)).toEqual([])
    const browser = await page.context().newCDPSession(page)
    await browser.send('Page.setFontSizes', { fontSizes: { standard: 32 } })
    await page.reload()
    await expect(menu(page)).toBeVisible()
    // The screens themselves are checked at this size once they are redrawn.
    const small = await menu(page).getByRole('link').evaluateAll((all) =>
      all.filter((e) => e.clientWidth < 44 || e.clientHeight < 44 || e.scrollWidth > e.clientWidth).map((e) => e.textContent),
    )
    expect(small).toEqual([])
  })
}

test('in high contrast only the selected place has a line', async ({ page, backend, person }) => {
  await open(page, { backend, person }, 1280)
  await page.emulateMedia({ forcedColors: 'active' })
  const lines = await menu(page).getByRole('link').evaluateAll((all) =>
    all.map((e) => {
      const { borderTopColor, borderBottomColor } = getComputedStyle(e)
      return [borderTopColor, borderBottomColor]
    }),
  )
  const none = 'rgb(255, 255, 255)'
  expect(lines).toEqual([[none, 'rgb(0, 0, 0)'], ...Array(4).fill([none, none])])
})

test('in high contrast the selected tab of a phone is underlined', async ({ page, backend, person }) => {
  await open(page, { backend, person }, 390)
  await page.emulateMedia({ forcedColors: 'active' })
  const lines = await menu(page).getByRole('link').evaluateAll((all) => all.map((e) => getComputedStyle(e).textDecorationLine))
  expect(lines).toEqual(['underline', 'none', 'none', 'none'])
})
