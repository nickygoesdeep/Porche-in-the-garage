import type { Page } from '@playwright/test'
import { faults } from './faults.js'
import { expect, signIn, test } from './fixtures.js'
import { difference } from './pixels.js'
import { usd, World, type Where } from './world.js'

const tall = async (page: Page) => Math.round((await page.locator('.blocks').boundingBox())!.height)
const key = (page: Page) => page.locator('.key li')

async function open(page: Page, where: Where, first: [string, number], free: number) {
  const w = new World(where)
  await w.account('Everyday', 'checking', usd(first[1] + 1650 + 1400 + 263.05 + 107.7 + 60 + free))
  await w.job(first[0], 'goal', {}, usd(first[1]))
  await w.job('Rent', 'bill', {}, usd(1650))
  await w.job('Trip to Lisbon', 'goal', {}, usd(1400))
  await w.job('Groceries', 'spending', {}, usd(263.05))
  await w.job('Gas', 'spending', {}, usd(107.7))
  await w.job('Electric', 'bill', {}, usd(60))
  await w.ready()
  await signIn(page)
  await expect(page.locator('.block').first()).toBeVisible()
}

test('every job is a block, and the ones too small for words are named under the map', async ({ page, backend, person }, { project }) => {
  await open(page, { backend, person }, ['Emergency fund', 6200], 3821.88)
  await expect(page.locator('.block')).toHaveCount(7)
  // Its amount is in the heading.
  await expect(page.locator('.block.free')).toHaveText('No job yet')
  await expect(page.locator('.block', { hasText: 'Rent' })).toHaveText('Rent$1,650')
  await expect(key(page)).toHaveText(['Bills', 'Spending', 'Goals'])
  await expect(page.locator('.undrawn')).toHaveText('Too small to label: Groceries $263.05, Gas $107.70, Electric $60')
  await expect(page.getByRole('list', { name: 'Where your money is' }).getByRole('listitem')).toHaveCount(7)
  expect(await tall(page)).toBe(project.name === 'phone' ? 230 : 216)
  expect(await faults(page)).toEqual([])
  await page.goto('/give')
  await expect(page.locator('.block.free')).toHaveText('No job yet')
  await expect.poll(() => tall(page)).toBe(project.name === 'phone' ? 192 : 216)
  expect(await faults(page)).toEqual([])
})

test('one huge job leaves the others small, with the rest a link away', async ({ page, backend, person }) => {
  await open(page, { backend, person }, ['House deposit', 86_400], 412.06)
  await expect(page.locator('.block')).toHaveCount(7)
  await expect(key(page)).toHaveText(['Bills', 'Spending', 'Goals', 'No job yet'])
  await expect(page.locator('.undrawn')).toHaveText('Too small to label: Rent $1,650, Trip to Lisbon $1,400, Groceries $263.05, and 2 more in Jobs')
  expect(await faults(page)).toEqual([])
  await page.getByRole('link', { name: 'and 2 more in Jobs' }).click()
  await expect(page).toHaveURL(/\/jobs$/)
})

test('the front page shows the free amount, and a taller map on a desktop', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.block.free')).toHaveText('No job yet$412')
  await expect(key(page)).toHaveText(['Bills', 'Spending', 'Goals'])
  await page.setViewportSize({ width: 1280, height: 844 })
  await expect.poll(() => tall(page)).toBe(380)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => tall(page)).toBe(230)
  // Read at once, while the blocks are still settling into the new width.
  expect(await faults(page)).toEqual([])
})

// The other checks measure boxes, and can't see one thing painted over another.
// A browser may round a pixel's colour by one step when it draws again, which nobody can see.
test('neither line of the free block is covered by what is behind the other', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => document.fonts.ready)
  const name = page.locator('.block.free span')
  const amount = page.locator('.block.free strong')
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    for (const [line, other] of [[name, amount], [amount, name]] as const) {
      // Without its letters, because the tail of a j may reach into the line below.
      await other.evaluate((e) => { e.style.color = 'transparent' })
      const behindOther = await line.screenshot({ animations: 'disabled' })
      await other.evaluate((e) => { e.style.visibility = 'hidden' })
      const alone = await line.screenshot({ animations: 'disabled' })
      await other.evaluate((e) => { e.removeAttribute('style') })
      expect(await difference(page, behindOther, alone), `${await line.textContent()}, ${colorScheme}`).toBeLessThanOrEqual(2)
    }
  }
})

test('with high contrast on, the blocks and the key keep the colours that tell them apart', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' })
  await page.goto('/')
  const colors = (selector: string) => page.locator(selector).evaluateAll((all) => new Set(all.map((e) => getComputedStyle(e).backgroundColor)).size)
  await expect(page.locator('.block')).toHaveCount(4)
  expect(await colors('.block:not(.free)')).toBe(3)
  expect(await colors('.key .dot')).toBe(3)
})
