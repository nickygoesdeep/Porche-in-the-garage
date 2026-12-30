import type { Page } from '@playwright/test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { currentDue } from '../../core/src/checkin.js'
import { saveCheckinPlace } from '../../data/checkins.js'
import { loadCheckins } from '../../data/profile.js'
import { faults } from './faults.js'
import { addAccount, expect, heading, signIn, test } from './fixtures.js'
import { usd, World } from './world.js'

/** Without it a phone lays the page out 980 wide. */
const PHONE = '<meta name="viewport" content="width=device-width">'

test('the checks see an amount cut in two, whatever its sign', async ({ page }) => {
  const amounts = ['$1,234.56', '-$1,234.56', '\u2212$1,234.56', '+$1,234.56']
  await page.setContent(PHONE + amounts.map((a) => `<p style="width: 40px; font: 16px Arial; overflow-wrap: anywhere">${a}</p>`).join(''))
  expect(await faults(page)).toEqual(amounts.map((a) => `an amount cut in two: ${a}`))
})

test('the checks see a small target and a spill outside the main part too', async ({ page }) => {
  await page.setContent(PHONE + '<nav><a href="/" style="display: block; width: 20px; height: 20px">A</a></nav><div class="inset" style="width: 60px"><p style="width: 90px">Words</p></div>')
  const found = await faults(page)
  expect(found.some((f) => f.startsWith('small target: <a'))).toBe(true)
  expect(found).toContain('spills: Words')
})

test('the checks see an icon left alone above its words, wherever a job says where it stands', async ({ page }) => {
  const list = (part: string, direction: string) =>
    `<div class="card"><p class="${part}"><span class="words" style="display: flex; gap: 4px; flex-direction: ${direction}"><svg class="icon" width="14" height="14"></svg><span>Ready</span></span></p></div>`
  for (const part of ['bills', 'job-line', 'job-status']) {
    await page.setContent(PHONE + list(part, 'row'))
    expect(await faults(page), part).toEqual([])
    await page.setContent(PHONE + list(part, 'column'))
    expect(await faults(page), part).toEqual(['icon alone: Ready'])
  }
})

test('the checks see text lying on other text, and not lines that stand close', async ({ page }) => {
  const under = (space: number) => `<div class="card" style="font: 16px/1.4 Arial"><h2 style="font-size: 16px; margin: 0">Net worth</h2><p style="margin: ${space}px 0 0">Since the first day</p></div>`
  await page.setContent(PHONE + under(-3) + '<div style="display: flex; font: 16px/1.1 Arial"><p>One line gypq</p><p>Another</p></div>')
  expect(await faults(page)).toEqual([])
  await page.setContent(PHONE + under(-10))
  expect(await faults(page)).toEqual(['lies on other text: Since the first day on Net worth'])
})

test('the checks see tabs whose words lie on each other, and not the page going under the tabs', async ({ page }) => {
  const tabs = (space: number) => `<nav style="position: fixed; inset: 0 0 auto; font: 16px/1.4 Arial"><a href="/" style="display: block; height: 44px">Accounts</a><a href="/" style="display: block; height: 44px; margin-top: ${space}px">Settings</a></nav>`
  const under = '<main style="font: 16px/1.4 Arial"><p style="margin: 0">Net worth</p></main>'
  await page.setContent(PHONE + under + tabs(0))
  expect(await faults(page)).toEqual([])
  await page.setContent(PHONE + under + tabs(-40))
  expect(await faults(page)).toEqual(['lies on other text: Settings on Accounts'])
})

test('nothing spills and every target is big enough, with long names and uneven amounts', async ({ page }) => {
  await signIn(page)
  await addAccount(page, 'Checking', `Everyday ${'account '.repeat(8)}`.trim(), '1,234,567.89')
  expect(await faults(page)).toEqual([])
  await page.getByRole('button', { name: 'Continue' }).click()
  const amounts = { Groceries: '412.55', Dining: '80', 'Gas and transport': '1200', Fun: '9', 'Emergency fund': '900000', Trip: '150000' }
  for (const [name, amount] of Object.entries(amounts)) {
    const box = page.getByRole('checkbox', { name, exact: true })
    await box.check()
    const item = page.getByRole('listitem').filter({ has: box })
    await item.getByLabel(/^How much/).fill(amount)
  }
  expect(await faults(page)).toEqual([])
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(heading(page, 'Give your money jobs')).toBeVisible()
  await page.getByRole('button', { name: 'Place them all for me' }).click()
  // The list for screen readers names every job, drawn or not.
  await expect(page.getByRole('list', { name: 'Where your money is' }).getByRole('listitem')).toHaveCount(7)
  expect(await faults(page)).toEqual([])
  await page.getByRole('button', { name: /^Leave/ }).click()
  await page.getByRole('button', { name: 'Finish setup' }).click()
  await expect(page.getByRole('link', { name: 'Accounts' })).toBeVisible()
  expect(await faults(page)).toEqual([])
  await page.getByRole('link', { name: 'Accounts' }).click()
  await expect(heading(page, 'Accounts')).toBeVisible()
  expect(await faults(page)).toEqual([])
})

/** Where the words themselves are, whatever space is around them. */
const wordsAt = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((e) => {
    const range = document.createRange()
    range.selectNodeContents(e)
    const { left, top, bottom } = range.getBoundingClientRect()
    return { left: Math.round(left), middle: Math.round((top + bottom) / 2) }
  })

test('every title starts where the pictures have it, and so do the words that stand on the page', async ({ page, backend, person }, { project }) => {
  const w = new World({ backend, person })
  await w.account('Everyday', 'checking', usd(1000))
  await w.job('Dining', 'spending', { target: usd(200) }, usd(100))
  await w.ready()
  await signIn(page)
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  const isPhone = project.name === 'phone'
  const left = isPhone ? 18 : 40
  /** Screens that are one column of 720, in the middle of a page 1280 wide. */
  const narrow = ['/activity/check', '/activity/import', '/activity/imports', '/activity/rules', '/suggestions', '/settings/ai-log', '/settings/delete-account']
  for (const path of ['/', '/give', '/jobs', '/activity', '/accounts', '/settings']) {
    await page.goto(path)
    if (path === '/' && !isPhone) continue
    await expect(page.locator('.title').first()).toBeVisible()
    const title = await wordsAt(page, '.title')
    expect(title.left, path).toBe(left)
    if (isPhone) expect(Math.abs(title.middle - 28), path).toBeLessThanOrEqual(1)
  }
  for (const path of [...narrow, `/jobs/${w.jobs.Dining!}`, '/jobs/6f1c1c86-0000-4000-8000-000000000000']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    const title = await wordsAt(page, 'h1')
    const inside = !isPhone && narrow.includes(path) ? 240 : 0
    expect(title.left, path).toBe(left + inside)
    const back = (await page.locator('.back .icon').boundingBox())!.x
    expect(Math.round(back), path).toBe(isPhone ? 12 : 34 + inside)
    if (isPhone) expect(Math.abs(title.middle - 64), path).toBeLessThanOrEqual(2)
    if ((await page.locator('.lead').count()) > 0) {
      const lead = await wordsAt(page, '.lead')
      expect(lead.left, path).toBe(left + inside)
      if (isPhone) expect(lead.middle, path).toBeGreaterThan(title.middle)
    }
  }
  if (!isPhone) return
  await page.goto('/give')
  expect(Math.round((await page.locator('.page .card').first().boundingBox())!.y)).toBe(56)
  await page.goto('/jobs')
  expect((await wordsAt(page, '.free-money > p')).left).toBe(18)
  await page.goto('/check-in')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  expect((await wordsAt(page, 'h1')).left).toBe(18)
})

test('on a desktop the words under a title, the rows of suggestions and two ways back stand as drawn', async ({ page, backend, person }, { project }) => {
  test.skip(project.name !== 'desktop', 'the phone has its own pictures')
  const w = new World({ backend, person })
  await w.account('Everyday', 'checking', usd(1000))
  await w.job('Dining', 'spending', { target: usd(200) })
  await w.job('Fun', 'spending', { target: usd(100) })
  await w.ready()
  await signIn(page)
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  const at = async (selector: string) => (await page.locator(selector).first().boundingBox())!

  for (const path of ['/activity/rules', '/suggestions', '/settings/ai-log']) {
    await page.goto(path)
    await expect(page.locator('.lead').first()).toBeVisible()
    const [title, lead] = [await at('.title'), await at('.lead')]
    expect(lead.y - title.y - title.height, path).toBeCloseTo(4, 0)
  }

  await page.goto('/give')
  await expect(page.locator('.suggestion')).toHaveCount(2)
  // The line between two of them is 1.
  expect(await page.locator('.suggestions li').evaluateAll((all) => all.map((e) => e.getBoundingClientRect().height))).toEqual([50, 51])

  // Left part way through a check-in, there is a way back to it over the screen's own.
  await saveCheckinPlace(w.db, { dueDate: currentDue(0, await loadCheckins(w.db), w.today).dueDate, step: 'catch_up' })
  await page.goto('/activity/rules')
  await expect(page.locator('.back')).toHaveText(['Back to your check-in', 'Activity'])
  const [first, second] = await page.locator('.back').evaluateAll((all) => all.map((e) => e.getBoundingClientRect().toJSON()))
  // Each has all of its 44 to press, with no space lost between them or above the title.
  expect([first.height, second.height]).toEqual([44, 44])
  expect(second.top).toBeCloseTo(first.bottom, 0)
  expect((await at('.title')).y).toBeCloseTo(second.bottom, 0)
})

test('the built site holds nothing of the test backend', () => {
  const site = 'test-results/site'
  const files = readdirSync(site, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
  expect(files.length).toBeGreaterThan(5)
  for (const file of files) {
    const text = readFileSync(join(file.parentPath, file.name), 'latin1')
    expect(/pglite|create policy/i.test(text), file.name).toBe(false)
  }
})

test('reading bank files is fetched only when wanted', () => {
  const files = readdirSync('test-results/site/assets').filter((name) => name.endsWith('.js'))
  const readers = files.filter((name) => readFileSync(join('test-results/site/assets', name), 'utf8').includes('BAD_DELIMITERS'))
  expect(readers).toHaveLength(1)
  expect(readers[0]).toMatch(/^ImportFile/)
})
