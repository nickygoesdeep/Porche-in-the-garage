import type { Page } from '@playwright/test'
import { addDays, addMonths, formatDay, formatDueDay } from '../../core/src/dates.js'
import { accountBalance, summary } from '../../core/src/ledger.js'
import type { Txn } from '../../core/src/types.js'
import { enterBalance } from '../../data/accounts.js'
import { dismiss, loadDismissals } from '../../data/suggestions.js'
import { removeJob } from '../../data/jobs.js'
import { loadRules } from '../../data/rules.js'
import { addTxns, deleteTxn, giveJobs, importTxns, saveTransfer, updateTxn, type NewTxn } from '../../data/writes.js'
import { faults, faultsAtEveryWidth, setTextSize } from './faults.js'
import { expect, heading, notices, signIn, test } from './fixtures.js'
import { difference } from './pixels.js'
import { today, usd, World, type Where } from './world.js'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const activity = async (page: Page) => {
  await page.getByRole('navigation').getByRole('link', { name: 'Activity' }).click()
  await expect(heading(page, 'Activity')).toBeFocused()
}
const row = (page: Page, name: string) => page.locator('a.txn').filter({ hasText: name })
const openRow = async (page: Page, name: string) => {
  await row(page, name).first().click()
  await expect(heading(page, name)).toBeFocused()
}

/** $1,000 in checking, savings, and a card owing $500 with $300 of it old. Groceries holds $300, Dining $100. */
async function everyday(where: Where): Promise<World> {
  const w = new World(where)
  await w.account('Everyday', 'checking', usd(1000))
  await w.account('Rainy day', 'savings', usd(200))
  await w.account('Visa', 'card', usd(-500), usd(300))
  await w.job('Groceries', 'spending', {}, usd(300))
  await w.job('Dining', 'spending', {}, usd(100))
  await w.ready()
  return w
}
const add = (w: World, merchant: string, amount: number, over: Partial<NewTxn> & { on?: string; job?: string } = {}) => {
  const { on = 'Everyday', job, ...rest } = over
  const cents = usd(amount)
  const splits = [{ jobId: job ? w.jobs[job]! : null, amount: cents }]
  return addTxns(w.db, [{ accountId: w.accounts[on]!, date: today, amount: cents, description: merchant, merchant, confirmed: true, counted: true, splits, ...rest }], crypto.randomUUID())
}
/** On a phone, money in and out is one line until it is opened. */
const openFlow = async (page: Page) => {
  const line = page.getByRole('region', { name: 'Money in and out' }).getByRole('button', { expanded: false }).first()
  if (test.info().project.name === 'phone') await line.click()
}
const find = async (w: World, merchant: string): Promise<Txn> => (await w.load()).txns.find((t) => t.merchant === merchant)!

test.describe('the list', () => {
  test('is grouped by day, in words, and can be searched and filtered', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await add(w, 'Corner Cafe', -12.5, { job: 'Dining' })
    await add(w, 'Lantern Books', -20, { date: addDays(today, -1) })
    await add(w, 'Payroll', 900, { date: addDays(today, -40) })
    await saveTransfer(w.db, { fromAccountId: w.accounts.Everyday!, toAccountId: w.accounts['Rainy day']!, amount: usd(50), date: today, description: 'Set aside', key: crypto.randomUUID() })
    await signIn(page)
    await activity(page)
    await expect(page.getByRole('heading', { level: 2, name: 'Today' })).toBeVisible()
    await expect(page.getByRole('heading', { level: 2, name: 'Yesterday' })).toBeVisible()
    await expect(row(page, 'Corner Cafe')).toContainText('$12.50')
    await expect(row(page, 'Corner Cafe')).not.toContainText(/[-−]\$/)
    await expect(row(page, 'Corner Cafe')).toContainText('Dining')
    await expect(row(page, 'Lantern Books')).toContainText('Needs a job')
    await expect(row(page, 'Payroll')).toContainText('No job yet')
    await expect(row(page, 'Transfer to Rainy day')).toHaveCount(1)
    await expect(row(page, 'Transfer from Everyday')).toHaveCount(1)
    await expect(page.getByText('5 transactions.')).toBeVisible()

    await page.getByLabel('Search').fill('cafe')
    await expect(page.getByText('1 transaction of 5.')).toBeVisible()
    // The search is still there after looking at a row, and focus is back on it.
    await openRow(page, 'Corner Cafe')
    await page.getByRole('link', { name: 'Activity', exact: true }).first().click()
    await expect(page.getByLabel('Search')).toHaveValue('cafe')
    await expect(row(page, 'Corner Cafe')).toBeFocused()
    await button(page, 'Clear search and filters').click()

    const filters = button(page, 'Filters')
    if (await filters.isVisible()) await filters.click()
    await page.getByRole('checkbox', { name: 'Needs a job' }).check()
    await expect(page.getByText('1 transaction of 5.')).toBeVisible()
    await expect(row(page, 'Lantern Books')).toBeVisible()
    await page.getByLabel('Account', { exact: true }).selectOption({ label: 'Visa' })
    await expect(page.getByText('Nothing matches.')).toBeVisible()
    await button(page, 'Clear search and filters').click()
    await page.getByLabel('Job', { exact: true }).selectOption({ label: 'Dining' })
    await expect(page.getByText('1 transaction of 5.')).toBeVisible()
  })

  test('shows money in and out by month, leaving out moves between accounts', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await add(w, 'Corner Cafe', -12.5, { job: 'Dining' })
    await add(w, 'Payroll', 900)
    await saveTransfer(w.db, { fromAccountId: w.accounts.Everyday!, toAccountId: w.accounts['Rainy day']!, amount: usd(50), date: today, description: 'Set aside', key: crypto.randomUUID() })
    await signIn(page)
    await activity(page)
    await openFlow(page)
    const month = page.getByRole('region', { name: 'Money in and out' }).getByRole('listitem').first()
    await expect(month).toContainText('so far')
    await expect(month).toContainText('In$900.00')
    await expect(month).toContainText('Out$12.50')
    await expect(month).toContainText('Difference+$887.50')
  })

  test('a card payment in history counts as money in and out until its two sides are joined', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    const past = { date: addDays(today, -70), counted: false }
    await add(w, 'Big Shop', -500, { ...past, on: 'Visa' })
    await add(w, 'Card Payment', -500, past)
    await add(w, 'Payment Thank You', 500, { ...past, on: 'Visa' })
    const figures = async () => {
      const l = await w.load()
      return [...Object.values(w.accounts).map((id) => accountBalance(l, id)), await w.free()]
    }
    const before = await figures()
    await signIn(page)
    await activity(page)
    await openFlow(page)
    const flow = page.getByRole('region', { name: 'Money in and out' })
    await expect(flow).toContainText('In$500.00')
    await expect(flow).toContainText('Out$1,000.00')
    await expect(flow).toContainText('1 possible transfer between your accounts is counted here')
    await flow.getByRole('link', { name: 'Check it' }).click()
    await button(page, "It's one transfer").click()
    await expect(page.getByText('Saved as one transfer.')).toBeVisible()
    expect(await figures()).toEqual(before)
    await page.getByRole('link', { name: 'Activity', exact: true }).first().click()
    await openFlow(page)
    await expect(flow).toContainText('In$0.00')
    await expect(flow).toContainText('Out$500.00')
    await expect(flow).not.toContainText('possible transfer')
  })

  test('starts on the first screen of a phone, with this month in one line that opens', async ({ page, backend, person }, { project }) => {
    test.skip(project.name !== 'phone', 'a wide screen has room for both side by side')
    const w = await everyday({ backend, person })
    await add(w, 'Payroll', 900, { date: `${today.slice(0, 7)}-01` })
    await add(w, 'Corner Cafe', -12.5)
    await add(w, 'Lantern Books', -20)
    await add(w, 'To savings', -75)
    await add(w, 'From checking', 75, { on: 'Rainy day' })
    await signIn(page)
    await activity(page)
    await expect(page.getByRole('link', { name: /^Things to check/ })).toBeVisible()
    const navTop = (await page.getByRole('navigation').boundingBox())!.y
    const bottoms = await page.locator('a.txn').evaluateAll((rows) => rows.map((r) => r.getBoundingClientRect().bottom))
    expect(bottoms.filter((bottom) => bottom <= navTop).length).toBeGreaterThanOrEqual(2)
    const line = page.getByRole('region', { name: 'Money in and out' }).getByRole('button', { name: /possible transfer/ })
    await expect(line).toContainText('$975 in, $107.50 out')
    await expect(page.getByText('Difference')).toBeHidden()
    await line.click()
    await expect(line).toHaveAttribute('aria-expanded', 'true')
    await expect(page.getByText('Difference')).toBeVisible()
  })

  test('says so when there is nothing, and is read-only offline', async ({ page, backend, person, network }) => {
    await everyday({ backend, person })
    await signIn(page)
    await activity(page)
    await expect(page.getByRole('heading', { name: 'Nothing here yet' })).toBeVisible()
    await network.setOffline(true)
    await expect(button(page, 'Add')).toBeDisabled()
  })

  test('shows what was paid without a sign and money in with a plus, and says which', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await add(w, 'Corner Cafe', -12.5, { job: 'Dining' })
    await add(w, 'Payroll', 900)
    await signIn(page)
    await activity(page)
    await expect(row(page, 'Corner Cafe').locator('.amount')).toHaveText('$12.50')
    await expect(row(page, 'Corner Cafe')).toHaveAccessibleName(/paid\s+\$12\.50$/)
    await expect(row(page, 'Payroll').locator('.amount')).toHaveText('+$900.00')
    await expect(row(page, 'Payroll')).toHaveAccessibleName(/money in\s+\+\$900\.00$/)
    // The day is written once, however many rows it has.
    await expect(page.getByRole('heading', { level: 2, name: 'Today' })).toHaveCount(1)
    await expect(page.locator('.day')).toHaveCount(1)
  })

  test('says a purchase with only part of it in a job still needs one, on its own page too', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    const splits = [{ jobId: w.jobs.Dining!, amount: usd(-30) }, { jobId: null, amount: usd(-20) }]
    await addTxns(w.db, [{ accountId: w.accounts.Everyday!, date: today, amount: usd(-50), description: 'Greenleaf', merchant: 'Greenleaf', confirmed: true, counted: true, splits }], crypto.randomUUID())
    await signIn(page)
    await activity(page)
    await expect(row(page, 'Greenleaf').locator('.words.note')).toHaveText('Part needs a job')
    await openRow(page, 'Greenleaf')
    await expect(page.locator('.facts')).toContainText('Part needs a job')
  })

  test('is a table with a side column on a desktop, and one column on a phone', async ({ page, backend, person }, { project }) => {
    const w = await everyday({ backend, person })
    await add(w, 'Corner Cafe', -12.5)
    await signIn(page)
    await activity(page)
    const isWide = project.name === 'desktop'
    await expect(page.locator('.columns > .column')).toHaveCount(isWide ? 2 : 1)
    await expect(page.locator('.txn-head')).toBeVisible({ visible: isWide })
    for (const name of [/^Things to check/, 'Past imports', '"Always do this" rules']) await expect(page.getByRole('link', { name })).toHaveCount(1)
    // One filled button, also with the form open.
    const filled = page.locator('main .button:not(.outline, .text)')
    await expect(filled).toHaveText(['Add'])
    await button(page, 'Add').click()
    await expect(filled).toHaveText(['Add it'])
  })

  test('is reached by keyboard after what stands beside it on a desktop, and stays at the left', async ({ page, backend, person }, { project }) => {
    test.skip(project.name !== 'desktop', 'one column on a phone')
    const w = await everyday({ backend, person })
    await add(w, 'Corner Cafe', -12.5)
    await signIn(page)
    await activity(page)
    const order = [
      page.getByRole('link', { name: /^Things to check/ }), page.getByRole('link', { name: 'Past imports' }), page.getByRole('link', { name: '"Always do this" rules' }),
      page.getByLabel('Search'),
    ]
    await button(page, 'Add').focus()
    for (const next of order) {
      await page.keyboard.press('Tab')
      await expect(next).toBeFocused()
    }
    const texts = await page.locator('main').innerText()
    expect(texts.indexOf('Money in and out')).toBeLessThan(texts.indexOf('Corner Cafe'))
    // Drawn as before: the list at the left and those at the right, both from the same line.
    for (const width of [1280, 900]) {
      await page.setViewportSize({ width, height: 844 })
      const list = (await page.locator('.column', { has: page.locator('.activity-list') }).last().boundingBox())!
      const side = (await page.locator('.column', { has: page.locator('.cash-flow') }).last().boundingBox())!
      expect(side.y).toBe(list.y)
      expect(side.x).toBeCloseTo(list.x + list.width + 16, 0)
      expect(side.width).toBeCloseTo(width === 1280 ? 360 : 300, 0)
    }
  })

  test('keeps the search, and the place in it, when the window is made narrow', async ({ page, backend, person }, { project }) => {
    test.skip(project.name !== 'desktop', 'a phone does not change width like this')
    const w = await everyday({ backend, person })
    await add(w, 'Corner Cafe', -12.5)
    await signIn(page)
    await activity(page)
    await page.getByLabel('Search').fill('cafe')
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(button(page, 'Filters')).toBeVisible()
    await expect(page.getByLabel('Search')).toHaveValue('cafe')
    await expect(page.getByLabel('Search')).toBeFocused()
    // And wide again.
    await page.setViewportSize({ width: 900, height: 844 })
    await expect(page.locator('.columns > .column')).toHaveCount(2)
    await expect(page.getByLabel('Search')).toHaveValue('cafe')
    await expect(page.getByLabel('Search')).toBeFocused()
  })

  test('shows the whole focus ring on a row', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await add(w, 'Corner Cafe', -12.5)
    await signIn(page)
    await activity(page)
    await page.getByLabel('Search').focus()
    await page.keyboard.press('Tab')
    await row(page, 'Corner Cafe').focus()
    expect(await row(page, 'Corner Cafe').evaluate((e) => getComputedStyle(e).outlineOffset)).toBe('-2px')
  })

  for (const size of [16, 32] as const) {
    test(`fits every width with text of ${size}px`, async ({ page, backend, person }) => {
      const w = await everyday({ backend, person })
      await add(w, 'Corner Cafe', -12.5, { job: 'Dining' })
      await add(w, 'Greenleaf Grocery', -1234.56)
      await add(w, 'Payroll', 2150)
      // "2 transactions, 1 possible transfer": the longest word on these screens.
      await add(w, 'Pharmacy', -12.45)
      await add(w, 'To savings', -75)
      await add(w, 'From checking', 75, { on: 'Rainy day' })
      await add(w, 'Phone Company', -75, { job: 'Groceries', confirmed: false })
      const splits = [{ jobId: w.jobs.Dining!, amount: usd(-30) }, { jobId: w.jobs.Groceries!, amount: usd(-20) }]
      await add(w, 'The Extraordinarily Well Stocked Neighborhood Hardware and Garden Shop', -50, { splits })
      await setTextSize(page, size)
      await signIn(page)
      await activity(page)
      await openFlow(page)
      if (test.info().project.name === 'phone') await button(page, 'Filters').click()
      expect(await faultsAtEveryWidth(page), 'Activity').toEqual({})
      await openRow(page, 'Corner Cafe')
      expect(await faultsAtEveryWidth(page), 'a purchase').toEqual({})
      await button(page, 'Delete').click()
      expect(await faultsAtEveryWidth(page), 'the question').toEqual({})
      await button(page, 'Keep it').click()
      await button(page, 'Edit').click()
      expect(await faultsAtEveryWidth(page), 'the form').toEqual({})
    })
  }
})

test.describe('the list, closely', () => {
  test('a line between two purchases of one day crosses the whole table', async ({ page, backend, person }, { project }) => {
    test.skip(project.name !== 'desktop', 'a phone has no line there')
    const w = await everyday({ backend, person })
    await add(w, 'Corner Cafe', -12.5)
    await add(w, 'Lantern Books', -20)
    await page.emulateMedia({ colorScheme: 'light' })
    await signIn(page)
    await activity(page)
    await expect(page.locator('.day li')).toHaveCount(2)
    const day = (await page.locator('.day').boundingBox())!
    const second = (await page.locator('.day li').nth(1).boundingBox())!
    // The 50 pixels at each end: under the date, and under the amount.
    const end = (x: number) => page.screenshot({ clip: { x, y: Math.round(second.y), width: 50, height: 1 } })
    const underAmount = await end(day.x + day.width - 50)
    expect(await difference(page, await end(day.x), underAmount)).toBe(0)
    // And it is a line, not the panel just above it.
    const above = await page.screenshot({ clip: { x: day.x, y: Math.round(second.y) - 3, width: 50, height: 1 } })
    expect(await difference(page, above, underAmount)).toBeGreaterThan(10)
  })

  for (const width of [320, 390]) {
    test(`with large text at ${width} wide, Filters is as tall as the search and no comma stands alone`, async ({ page, backend, person }) => {
      const w = await everyday({ backend, person })
      await add(w, 'Pharmacy', -12.45)
      await add(w, 'Corner Cafe', -12.45)
      await add(w, 'To savings', -75)
      await add(w, 'From checking', 75, { on: 'Rainy day' })
      await setTextSize(page, 32)
      await page.setViewportSize({ width, height: 844 })
      await signIn(page)
      await activity(page)
      const box = (await page.locator('.search-row .box').boundingBox())!
      const filters = (await button(page, 'Filters').boundingBox())!
      expect(filters.height).toBeCloseTo(box.height, 0)
      const commas = () =>
        page.locator('.to-check .hint, .line-links > a .hint').first().evaluate((e) => {
          const text = e.firstChild!
          const topAt = (i: number) => {
            const range = document.createRange()
            range.setStart(text, i)
            range.setEnd(text, i + 1)
            return Math.round(range.getBoundingClientRect().top)
          }
          return [...text.textContent!.matchAll(/,/g)].map(({ index }) => topAt(index) - topAt(index - 1))
        })
      expect(await commas()).toEqual([0])
      await openRow(page, 'Pharmacy')
      expect(await commas(), 'on a purchase').toEqual([0])
    })
  }
})

test.describe('adding by hand', () => {
  test('a purchase, whose job has to be chosen, and which can overspend it', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await signIn(page)
    await activity(page)
    await button(page, 'Add').click()
    await page.getByLabel('Who did you pay?').fill('Corner Cafe')
    await page.getByLabel('Amount', { exact: true }).fill('108')
    await button(page, 'Add it').click()
    await expect(page.getByText('Choose a job, or "No job yet".')).toBeVisible()
    await expect(page.getByLabel('Which job is it for?')).toBeFocused()
    await page.getByLabel('Which job is it for?').selectOption({ label: 'Dining ($100)' })
    await expect(page.getByText('Dining will be overspent by $8.')).toBeVisible()
    await button(page, 'Add it').click()
    await expect(page.getByText('Dining is overspent by $8.')).toBeVisible()
    await expect(button(page, 'Add')).toBeFocused()
    expect([await w.holds('Dining'), accountBalance(await w.load(), w.accounts.Everyday!)]).toEqual([usd(-8), usd(892)])
    await page.getByRole('link', { name: 'Cover it' }).click()
    await expect(heading(page, 'Dining')).toBeVisible()
    await expect(button(page, 'Cover $8')).toBeVisible()
  })

  test('a split, which is not saved until it adds up', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await signIn(page)
    await activity(page)
    await button(page, 'Add').click()
    await page.getByLabel('Who did you pay?').fill('Greenleaf')
    await page.getByLabel('Amount', { exact: true }).fill('50')
    await button(page, 'Split it between jobs').click()
    await page.getByLabel('Job 1', { exact: true }).selectOption({ label: 'Groceries ($300)' })
    await page.getByLabel('Amount 1', { exact: true }).fill('30')
    await page.getByLabel('Job 2', { exact: true }).selectOption({ label: 'Dining ($100)' })
    await page.getByLabel('Amount 2', { exact: true }).fill('15')
    await expect(page.getByText('$5 still needs a place.')).toBeVisible()
    await button(page, 'Add it').click()
    await expect(page.getByText("It can't be saved until the parts add up.")).toBeVisible()
    expect((await w.load()).txns).toEqual([])
    await button(page, 'Add the $5 left, job 2').click()
    await expect(page.getByLabel('Amount 2', { exact: true })).toHaveValue('20')
    await expect(page.getByText('It adds up.')).toBeVisible()
    await button(page, 'Add it').click()
    await expect(row(page, 'Greenleaf')).toContainText('Split: Groceries, Dining')
    expect([await w.holds('Groceries'), await w.holds('Dining')]).toEqual([usd(270), usd(80)])
  })

  test('money in, which waits for a job', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    const free = await w.free()
    await signIn(page)
    await activity(page)
    await button(page, 'Add').click()
    await page.getByRole('radio', { name: 'Money came in' }).check()
    await page.getByLabel('Who was it from?').fill('Payroll')
    await page.getByLabel('Amount', { exact: true }).fill('250')
    await button(page, 'Add it').click()
    await expect(row(page, 'Payroll')).toContainText('+$250.00')
    expect(await w.free()).toBe(free + usd(250))
  })

  test('a card payment, as a transfer with the part that pays old debt', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await w.job('Pay off Visa', 'debt', { accountId: w.accounts.Visa! }, usd(150))
    await signIn(page)
    await activity(page)
    await button(page, 'Add').click()
    await page.getByRole('radio', { name: /I moved money between my accounts/ }).check()
    await page.getByLabel('From', { exact: true }).selectOption({ label: 'Everyday' })
    await page.getByLabel('To', { exact: true }).selectOption({ label: 'Visa' })
    await page.getByLabel('Amount', { exact: true }).fill('350')
    await expect(page.getByLabel('How much of it pays off the old balance on Visa?')).toHaveValue('150')
    await button(page, 'Add it').click()
    await expect(row(page, 'Transfer to Visa')).toBeVisible()
    const l = await w.load()
    expect([accountBalance(l, w.accounts.Everyday!), accountBalance(l, w.accounts.Visa!), await w.holds('Pay off Visa')]).toEqual([usd(650), usd(-150), 0])
  })

  test('a card payment moved to a day with no old debt saves none, whatever was typed for it before', async ({ page, backend, person }) => {
    const w = new World({ backend, person })
    await w.account('Everyday', 'checking', usd(1000))
    await w.account('Visa', 'card', 0)
    await w.account('Amex', 'card', usd(-300), usd(300))
    await w.job('Dining', 'spending', {}, usd(200))
    await w.ready()
    // New charges the payment covers first, so none of it is money put by on the card.
    await add(w, 'Corner Cafe', -100, { on: 'Visa', job: 'Dining', date: addDays(today, -12) })
    const over = { amount: usd(300), date: addDays(today, -5), description: 'Moved over', outDebtPortion: usd(-300), inDebtPortion: usd(300) }
    await saveTransfer(w.db, { ...over, fromAccountId: w.accounts.Visa!, toAccountId: w.accounts.Amex!, key: crypto.randomUUID() })
    expect(await w.free()).toBe(usd(800))
    await signIn(page)
    await activity(page)
    await button(page, 'Add').click()
    await page.getByRole('radio', { name: /I moved money between my accounts/ }).check()
    await page.getByLabel('From', { exact: true }).selectOption({ label: 'Everyday' })
    await page.getByLabel('To', { exact: true }).selectOption({ label: 'Visa' })
    await page.getByLabel('Amount', { exact: true }).fill('100')
    const part = page.getByLabel('How much of it pays off the old balance on Visa?')
    await part.fill('160')
    await expect(page.getByText('It can be at most $100.')).toBeVisible()
    await part.fill('60')
    await expect(page.getByText('It can be at most $100.')).toHaveCount(0)
    await page.getByLabel('Date', { exact: true }).fill(addDays(today, -10))
    await expect(part).toHaveCount(0)
    await button(page, 'Add it').click()
    await expect(page.getByText('Added.')).toBeVisible()
    const payment = (await w.load()).txns.find((t) => t.amount === usd(100))!
    expect(payment.debtPortion).toBe(0)
    expect(await w.free()).toBe(usd(800))
  })

  test('is saved once when the reply is lost, and keeps what was typed when it fails', async ({ page, backend, person, network }) => {
    const w = await everyday({ backend, person })
    await signIn(page)
    await activity(page)
    await button(page, 'Add').click()
    await page.getByLabel('Who did you pay?').fill('Corner Cafe')
    await page.getByLabel('Amount', { exact: true }).fill('9')
    await page.getByLabel('Which job is it for?').selectOption({ label: 'No job yet' })
    network.fail('POST', '/rpc/add_transactions', 'refused')
    await button(page, 'Add it').click()
    await expect(page.getByText('Nothing was saved. Check the figures, then save it again.')).toBeVisible()
    await expect(page.getByLabel('Who did you pay?')).toHaveValue('Corner Cafe')
    network.fail('POST', '/rpc/add_transactions', 'lost')
    await button(page, 'Add it').click()
    await expect(row(page, 'Corner Cafe')).toHaveCount(1)
    expect((await w.load()).txns).toHaveLength(1)
  })
})

test.describe('changing', () => {
  test('is the amount and the facts, and Edit takes their place until it is closed', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await add(w, 'Corner Cafe', -12.5, { job: 'Dining' })
    await signIn(page)
    await activity(page)
    await openRow(page, 'Corner Cafe')
    const details = page.getByRole('region', { name: 'Details' })
    await expect(details.locator('.figure')).toHaveText('paid $12.50')
    await expect(details.locator('.facts')).toContainText('Dining $12.50')
    await expect(details.locator('.facts dt')).toHaveText(['Date', 'Account', 'Job'])
    await expect(details.getByRole('button')).toHaveText(['Edit', 'Delete', "It's a move between my accounts"])
    expect(await faults(page)).toEqual([])

    await button(page, 'Edit').click()
    await expect(page.getByRole('heading', { name: 'Edit', exact: true })).toBeFocused()
    await expect(page.locator('.facts')).toHaveCount(0)
    for (const name of ['Delete', "It's a move between my accounts"]) await expect(button(page, name)).toBeDisabled()
    await button(page, 'Cancel').click()
    await expect(details.locator('.facts')).toBeVisible()
    for (const name of ['Delete', "It's a move between my accounts"]) await expect(button(page, name)).toBeEnabled()
    await expect(button(page, 'Edit')).toBeFocused()

    // A question opens under what it is about, in the same panel.
    await button(page, 'Delete').click()
    await expect(details.locator('.inset').getByRole('heading', { name: 'Delete' })).toBeFocused()
    await expect(details.locator('.facts')).toBeVisible()
    await expect(page.locator('main .button:not(.outline, .text)')).toHaveText(['Delete it'])
    expect(await faults(page)).toEqual([])
  })

  test('its buttons fill the panel on a phone, and keep their own width on a desktop', async ({ page, backend, person }, { project }) => {
    const w = await everyday({ backend, person })
    await add(w, 'Corner Cafe', -12.5, { job: 'Dining' })
    await signIn(page)
    await activity(page)
    await openRow(page, 'Corner Cafe')
    const facts = (await page.locator('.facts').boundingBox())!
    const [edit, remove, move] = await Promise.all(['Edit', 'Delete', "It's a move between my accounts"].map(async (name) => (await button(page, name).boundingBox())!))
    expect(remove!.y).toBe(edit!.y)
    if (project.name === 'desktop') return expect(edit!.width).toBeLessThan(100)
    expect(edit!.x).toBeCloseTo(facts.x, 0)
    expect(remove!.width).toBeCloseTo(edit!.width, 0)
    expect(remove!.x + remove!.width).toBeCloseTo(facts.x + facts.width, 0)
    expect(move!.y).toBeGreaterThan(edit!.y)
    expect([Math.round(move!.x), Math.round(move!.width)]).toEqual([Math.round(facts.x), Math.round(facts.width)])
    // Under the form there is no Edit, and it still has a row of its own.
    await button(page, 'Edit').click()
    const alone = await Promise.all(['Delete', "It's a move between my accounts"].map(async (name) => (await button(page, name).boundingBox())!))
    expect(alone[1]!.y).toBeGreaterThanOrEqual(alone[0]!.y + alone[0]!.height)
  })

  test('the jobs of a split can each be pressed, with none lying over another', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    const splits = [{ jobId: w.jobs.Dining!, amount: usd(-30) }, { jobId: w.jobs.Groceries!, amount: usd(-20) }]
    await addTxns(w.db, [{ accountId: w.accounts.Everyday!, date: today, amount: usd(-50), description: 'Greenleaf', merchant: 'Greenleaf', confirmed: true, counted: true, splits }], crypto.randomUUID())
    await signIn(page)
    await activity(page)
    await openRow(page, 'Greenleaf')
    await expect(page.locator('.facts li')).toHaveText(['Dining $30.00', 'Groceries $20.00'])
    await expect(page.locator('.facts dt')).toHaveText(['Date', 'Account', 'Jobs'])
    const boxes = await Promise.all((await page.locator('.facts a').all()).map((a) => a.boundingBox()))
    expect(boxes[0]!.y + boxes[0]!.height).toBeLessThanOrEqual(boxes[1]!.y + 0.5)
    expect(await faults(page)).toEqual([])
  })

  test('a job, then "always do this", which can be taken back', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await add(w, 'Corner Cafe', -12.5, { job: 'Groceries' })
    await signIn(page)
    await activity(page)
    await openRow(page, 'Corner Cafe')
    await button(page, 'Edit').click()
    await page.getByLabel('Which job is it for?').selectOption({ label: 'Dining ($100)' })
    await button(page, 'Save').click()
    await expect(page.getByRole('heading', { name: 'Always put Corner Cafe in Dining?' })).toBeVisible()
    await expect(page.locator('main .button:not(.outline, .text)')).toHaveText(['Always do this'])
    // Nothing is remembered until they say so.
    expect(await loadRules(w.db)).toEqual([])
    await button(page, 'Always do this').click()
    await expect(page.getByText('From now on, their imports start with this job.')).toBeVisible()
    expect(await loadRules(w.db)).toMatchObject([{ merchant: 'Corner Cafe', jobId: w.jobs.Dining! }])
    expect([await w.holds('Groceries'), await w.holds('Dining')]).toEqual([usd(300), usd(87.5)])

    await page.getByRole('link', { name: 'Activity', exact: true }).first().click()
    await page.getByRole('link', { name: '"Always do this" rules' }).click()
    await button(page, 'Remove the rule for Corner Cafe').click()
    await expect(page.getByText('You have none.')).toBeVisible()
    expect(await loadRules(w.db)).toEqual([])
  })

  test('a name and a job together, and the rule still looks for the name the bank uses', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    const file = (date: string) => ({ date, amount: usd(-12.5), description: 'CORNER CAFE', merchant: 'Corner Cafe', fingerprint: date })
    const map = { date: 'Date', description: 'Description', amount: 'Amount', dateFormat: 'MDY', flipSign: false } as const
    await importTxns(w.db, w.accounts.Everyday!, [file(addDays(today, -1))], map, crypto.randomUUID())
    await signIn(page)
    await activity(page)
    await openRow(page, 'Corner Cafe')
    await button(page, 'Edit').click()
    await page.getByLabel('Who did you pay?').fill('Breakfast place')
    await page.getByLabel('Which job is it for?').selectOption({ label: 'Dining ($100)' })
    await button(page, 'Save').click()
    await expect(page.getByRole('heading', { name: 'Always put Corner Cafe in Dining?' })).toBeVisible()
    await expect(page.getByText("Corner Cafe is the bank's name for Breakfast place, so that's the name we'll look for.")).toBeVisible()
    await button(page, 'Always do this').click()
    await expect(page.getByText('From now on, their imports start with this job.')).toBeVisible()
    await importTxns(w.db, w.accounts.Everyday!, [file(today)], map, crypto.randomUUID())
    expect((await find(w, 'Corner Cafe')).splits).toEqual([{ jobId: w.jobs.Dining!, amount: usd(-12.5) }])
  })

  test('an amount, a date and a split', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await add(w, 'Corner Cafe', -12.5, { job: 'Groceries' })
    await signIn(page)
    await activity(page)
    await openRow(page, 'Corner Cafe')
    await button(page, 'Edit').click()
    await page.getByLabel('Amount', { exact: true }).fill('20')
    await page.getByLabel('Date', { exact: true }).fill(addDays(today, -2))
    await button(page, 'Split it between jobs').click()
    await page.getByLabel('Amount 1', { exact: true }).fill('15')
    await page.getByLabel('Job 2', { exact: true }).selectOption({ label: 'Dining ($100)' })
    await page.getByLabel('Amount 2', { exact: true }).fill('5')
    await button(page, 'Save').click()
    await expect(page.getByText('Saved.')).toBeVisible()
    // With nothing else to say it is a line on the page, not a panel.
    await expect(page.getByRole('status').filter({ hasText: 'Saved.' }).locator('.card')).toHaveCount(0)
    expect(await find(w, 'Corner Cafe')).toMatchObject({ amount: usd(-20), date: addDays(today, -2) })
    expect([await w.holds('Groceries'), await w.holds('Dining')]).toEqual([usd(285), usd(95)])
  })

  test('what was changed on another device is refused, and then shown', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await add(w, 'Corner Cafe', -12.5, { job: 'Dining' })
    await signIn(page)
    await activity(page)
    await openRow(page, 'Corner Cafe')
    await button(page, 'Edit').click()
    const cafe = await find(w, 'Corner Cafe')
    await updateTxn(w.db, cafe.id, { amount: usd(-30), splits: [{ jobId: w.jobs.Dining!, amount: usd(-30) }] })
    await page.getByLabel('Which job is it for?').selectOption({ label: 'Groceries ($300)' })
    await button(page, 'Save').click()
    await expect(page.getByText('Something has changed since, so nothing was done.')).toBeVisible()
    await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('30')
    expect(await w.holds('Dining')).toBe(usd(70))
    await button(page, 'Save').click()
    await expect(page.getByText('Saved.')).toBeVisible()
    expect([await w.holds('Groceries'), await w.holds('Dining')]).toEqual([usd(270), usd(100)])
  })

  test('deleting a payment says its bill is due again', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await w.job('Phone', 'bill', { target: usd(40), dueDate: today, repeat: 'monthly' }, usd(40))
    await add(w, 'Nimbus Mobile', -40, { job: 'Phone' })
    await signIn(page)
    await activity(page)
    await openRow(page, 'Nimbus Mobile')
    await button(page, 'Delete').click()
    const next = formatDueDay(addMonths(today, 1), today)
    await expect(page.getByText(`Phone will next be due ${formatDueDay(today, today)} instead of ${next}.`)).toBeVisible()
    await button(page, 'Delete it').click()
    await expect(heading(page, 'Activity')).toBeVisible()
    await expect(page.getByText(`Phone is now next due ${formatDueDay(today, today)}. It was ${next}.`)).toBeVisible()
    expect((await w.load()).txns).toEqual([])
  })

  test('a transfer changes or goes on both sides, or is taken apart', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await saveTransfer(w.db, { fromAccountId: w.accounts.Everyday!, toAccountId: w.accounts['Rainy day']!, amount: usd(50), date: today, description: 'Set aside', key: crypto.randomUUID() })
    await signIn(page)
    await activity(page)
    await row(page, 'Transfer from Everyday').click()
    await button(page, 'Edit').click()
    await page.getByLabel('Amount', { exact: true }).fill('60')
    await button(page, 'Save').click()
    await expect(page.getByText('Saved.')).toBeVisible()
    expect((await w.load()).txns.map((t) => t.amount).toSorted((a, b) => a - b)).toEqual([usd(-60), usd(60)])
    await button(page, "It's not a transfer").click()
    await button(page, 'Separate them').click()
    await expect(page.getByText('They are two separate transactions now.')).toBeVisible()
    expect((await w.load()).txns.map((t) => t.transferId)).toEqual([null, null])
    // Having said no, it is not suggested again.
    await page.getByRole('link', { name: /^Things to check/ }).click()
    await expect(page.getByText('Is this one transfer?')).toHaveCount(0)
  })

  test('a row becomes a transfer, adding its other half', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await add(w, 'Card Payment', -100)
    await signIn(page)
    await activity(page)
    await openRow(page, 'Card Payment')
    await button(page, "It's a move between my accounts").click()
    await page.getByLabel('Which account did it go to?').selectOption({ label: 'Visa' })
    await expect(page.getByText("The other side isn't in Visa yet")).toBeVisible()
    await button(page, 'Save as a transfer').click()
    await expect(page.getByText('Saved as one transfer.')).toBeVisible()
    const l = await w.load()
    expect(accountBalance(l, w.accounts.Visa!)).toBe(usd(-400))
    expect(new Set(l.txns.map((t) => t.transferId)).size).toBe(1)
  })

  test('a payment into a loan whose balance was typed that day says it counts on top, on both forms', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await w.account('Car loan', 'loan', usd(-900))
    await enterBalance(w.db, { accountId: w.accounts['Car loan']!, date: today, balance: usd(-500) })
    await add(w, 'Loan Co', -100)
    await signIn(page)
    await activity(page)
    await openRow(page, 'Loan Co')
    await button(page, "It's a move between my accounts").click()
    await page.getByLabel('Which account did it go to?').selectOption({ label: 'Rainy day' })
    const line = page.getByText('You entered a balance for')
    await expect(line).toHaveCount(0)
    await page.getByLabel('Which account did it go to?').selectOption({ label: 'Car loan' })
    await expect(line).toHaveText(`You entered a balance for Car loan on ${formatDay(today, today)}. This counts on top of it, so you'll owe $400.`)
    expect(await faults(page)).toEqual([])
    await page.getByLabel('Which job does the money come from?').selectOption({ label: 'No job yet' })
    await button(page, 'Save as a transfer').click()
    await expect(page.getByText('Saved as one transfer.')).toBeVisible()
    expect(accountBalance(await w.load(), w.accounts['Car loan']!)).toBe(usd(-400))

    await page.getByRole('navigation').getByRole('link', { name: 'Activity' }).click()
    await button(page, 'Add').click()
    await page.getByRole('radio', { name: 'I moved money between my accounts' }).check()
    await page.getByLabel('From', { exact: true }).selectOption({ label: 'Everyday' })
    await page.getByLabel('To', { exact: true }).selectOption({ label: 'Car loan' })
    await page.getByLabel('Amount', { exact: true }).fill('50')
    await page.getByLabel(/^Which job/).selectOption({ label: 'No job yet' })
    await expect(line).toContainText("so you'll owe $350.")
    await button(page, 'Add it').click()
    await expect.poll(async () => accountBalance(await w.load(), w.accounts['Car loan']!)).toBe(usd(-350))
  })

  test.describe('on the day both accounts were set up', () => {
    /** A $200 move out of checking today, from the bank's file, so the balance typed in today has it already. */
    const setUpToday = async (where: Where & { page: Page }, counted: boolean) => {
      const w = new World(where)
      await w.account('Everyday', 'checking', usd(1000), 0, today)
      await w.account('Rainy day', 'savings', usd(500), 0, today)
      await w.account('Visa', 'card', usd(-500), usd(500), today)
      await w.ready()
      if (counted) await add(w, 'Moved', -200)
      else {
        const row = { date: today, amount: usd(-200), description: 'Moved', merchant: 'Moved', fingerprint: 'a' }
        const map = { date: 'Date', description: 'Description', amount: 'Amount', dateFormat: 'MDY', flipSign: false } as const
        await importTxns(w.db, w.accounts.Everyday!, [row], map, crypto.randomUUID())
      }
      await signIn(where.page)
      await activity(where.page)
      await openRow(where.page, 'Moved')
      await button(where.page, "It's a move between my accounts").click()
      return w
    }
    const figures = async (w: World) => {
      const l = await w.load()
      const { netWorth, noJobYet } = summary(l)
      return { netWorth, noJobYet, savings: accountBalance(l, w.accounts['Rainy day']!), visa: accountBalance(l, w.accounts.Visa!) }
    }
    const NOW = { netWorth: usd(1000), noJobYet: usd(1500), savings: usd(500), visa: usd(-500) }
    const inStart = (page: Page, account: string) => page.getByRole('checkbox', { name: `It was already in the balance ${account} started with` })

    for (const other of ['Rainy day', 'Visa']) {
      test(`a move to ${other} that the starting balances have already changes no figure`, async ({ page, backend, person }) => {
        const w = await setUpToday({ page, backend, person }, false)
        expect(await figures(w)).toEqual(NOW)
        await page.getByLabel('Which account did it go to?').selectOption({ label: other })
        await expect(inStart(page, other)).toBeChecked()
        await expect(page.getByText('comes off the old balance')).toHaveCount(0)
        await button(page, 'Save as a transfer').click()
        await expect(page.getByText('Saved as one transfer.')).toBeVisible()
        expect(await figures(w)).toEqual(NOW)
        expect((await w.load()).txns.map((t) => [t.counted, t.debtPortion, t.transferId !== null])).toEqual([[false, 0, true], [false, 0, true]])
      })
    }

    test('one that no starting balance has only moves money, and says what comes off the card', async ({ page, backend, person }) => {
      const w = await setUpToday({ page, backend, person }, true)
      await page.getByLabel('Which account did it go to?').selectOption({ label: 'Visa' })
      await expect(inStart(page, 'Visa')).not.toBeChecked()
      await expect(page.getByText('$200 of it comes off the old balance.')).toBeVisible()
      await button(page, 'Save as a transfer').click()
      await expect(page.getByText('Saved as one transfer.')).toBeVisible()
      expect(await figures(w)).toEqual({ ...NOW, noJobYet: usd(1300), visa: usd(-300) })
    })

    test('the answer decides for the other side alone', async ({ page, backend, person }) => {
      const w = await setUpToday({ page, backend, person }, false)
      await page.getByLabel('Which account did it go to?').selectOption({ label: 'Visa' })
      await inStart(page, 'Visa').uncheck()
      await expect(page.getByText('$200 of it comes off the old balance.')).toBeVisible()
      // Another account is another question.
      await page.getByLabel('Which account did it go to?').selectOption({ label: 'Rainy day' })
      await expect(inStart(page, 'Rainy day')).toBeChecked()
      await inStart(page, 'Rainy day').uncheck()
      expect(await faults(page)).toEqual([])
      await button(page, 'Save as a transfer').click()
      await expect(page.getByText('Saved as one transfer.')).toBeVisible()
      expect(await figures(w)).toEqual({ ...NOW, netWorth: usd(1200), noJobYet: usd(1700), savings: usd(700) })
    })
  })

  test('a transfer that only one starting balance had says which, and both answers are saved together', async ({ page, backend, person }) => {
    const w = new World({ backend, person })
    await w.account('Everyday', 'checking', usd(1000), 0, today)
    await w.account('Rainy day', 'savings', usd(500), 0, today)
    await w.ready()
    await saveTransfer(w.db, { fromAccountId: w.accounts.Everyday!, toAccountId: w.accounts['Rainy day']!, amount: usd(200), date: today, description: 'Set aside', counted: true, key: crypto.randomUUID() })
    const counted = async () => Object.fromEntries((await w.load()).txns.map((t) => [t.amount < 0 ? 'out' : 'in', t.counted]))
    const box = (account: string) => page.getByRole('checkbox', { name: `It was already in the balance ${account} started with` })
    await signIn(page)
    await activity(page)
    await row(page, 'Transfer from Everyday').click()
    const save = async () => {
      await button(page, 'Save').click()
      await expect(page.getByText('Saved.')).toBeVisible()
      await button(page, 'Edit').click()
    }
    await button(page, 'Edit').click()
    await box('Everyday').check()
    await save()
    expect(await counted()).toEqual({ out: false, in: true })
    await expect(box('Everyday')).toBeChecked()
    await expect(box('Rainy day')).not.toBeChecked()
    expect(await faults(page)).toEqual([])
    await box('Everyday').uncheck()
    await box('Rainy day').check()
    await save()
    expect(await counted()).toEqual({ out: true, in: false })
  })

  test('a new transfer has one answer for both sides, which stays as shown when an account is chosen after it', async ({ page, backend, person }) => {
    const w = new World({ backend, person })
    await w.account('Everyday', 'checking', usd(1000), 0, today)
    await w.account('Rainy day', 'savings', usd(500), 0, today)
    await w.ready()
    await signIn(page)
    await activity(page)
    await button(page, 'Add').click()
    await page.getByRole('radio', { name: /between my accounts/ }).check()
    await page.getByLabel('From', { exact: true }).selectOption({ label: 'Everyday' })
    await page.getByRole('checkbox', { name: 'It was already in the balance Everyday started with' }).check()
    await page.getByLabel('To', { exact: true }).selectOption({ label: 'Rainy day' })
    await expect(page.getByRole('checkbox', { name: 'It was already in the balances both accounts started with' })).toBeChecked()
    await page.getByLabel('Amount', { exact: true }).fill('200')
    await button(page, 'Add it').click()
    await expect(row(page, 'Transfer from Everyday')).toBeVisible()
    expect((await w.load()).txns.map((t) => t.counted)).toEqual([false, false])
  })

  test('says what was saved when only the other half was', async ({ page, backend, person, network }) => {
    const w = await everyday({ backend, person })
    await add(w, 'Card Payment', -100)
    await signIn(page)
    await activity(page)
    await openRow(page, 'Card Payment')
    await button(page, "It's a move between my accounts").click()
    await page.getByLabel('Which account did it go to?').selectOption({ label: 'Visa' })
    network.fail('POST', '/rpc/link_transfer', 'refused')
    await button(page, 'Save as a transfer').click()
    await expect(page.getByText(/The first part was saved\. We couldn't confirm the rest/)).toBeVisible()
    // Pressing again finds the half that is there now, and adds no other.
    await expect(page.getByText('Visa has the other side already')).toBeVisible()
    await button(page, 'Save as a transfer').click()
    await expect(page.getByText('Saved as one transfer.')).toBeVisible()
    expect((await w.load()).txns).toHaveLength(2)
  })
})

test.describe('a job deleted on another device after it was chosen has to be chosen again', () => {
  const CHOOSE = 'Choose a job, or "No job yet".'
  /** Then loads everything again, as coming back online does. */
  const remove = async (w: World, network: { setOffline(on: boolean): Promise<void> }) => {
    await removeJob(w.db, w.jobs.Fun!)
    await network.setOffline(true)
    await network.setOffline(false)
  }
  const isAskedAgain = async (page: Page, label: string, press: string, error = CHOOSE) => {
    const job = page.getByLabel(label, { exact: true })
    await expect(job.locator('option:checked')).toHaveText('Choose a job')
    await button(page, press).click()
    await expect(page.getByText(error, { exact: true })).toBeVisible()
    await expect(job).toHaveAttribute('aria-invalid', 'true')
  }
  const start = async (where: Where) => {
    const w = await everyday(where)
    await w.account('Car loan', 'loan', usd(-900))
    await w.job('Fun', 'spending')
    return w
  }
  const FROM = 'Which job does the money come from?'

  test('on a new purchase', async ({ page, backend, person, network }) => {
    const w = await start({ backend, person })
    await signIn(page)
    await activity(page)
    await button(page, 'Add').click()
    await page.getByLabel('Who did you pay?').fill('Corner Cafe')
    await page.getByLabel('Amount', { exact: true }).fill('8')
    await page.getByLabel('Which job is it for?').selectOption({ label: 'Fun ($0)' })
    await remove(w, network)
    await isAskedAgain(page, 'Which job is it for?', 'Add it')
    expect((await w.load()).txns).toHaveLength(0)
  })

  test('on a purchase to check', async ({ page, backend, person, network }) => {
    const w = await start({ backend, person })
    await add(w, 'Corner Cafe', -8)
    await signIn(page)
    await activity(page)
    await page.getByRole('link', { name: /^Things to check/ }).click()
    await page.getByLabel('Job', { exact: true }).selectOption({ label: 'Fun ($0)' })
    await remove(w, network)
    await isAskedAgain(page, 'Job', 'Save', 'Choose a job.')
    expect((await find(w, 'Corner Cafe')).splits).toEqual([{ jobId: null, amount: usd(-8) }])
  })

  test('on a row that becomes a transfer', async ({ page, backend, person, network }) => {
    const w = await start({ backend, person })
    await add(w, 'Loan Co', -100)
    await signIn(page)
    await activity(page)
    await openRow(page, 'Loan Co')
    await button(page, "It's a move between my accounts").click()
    await page.getByLabel('Which account did it go to?').selectOption({ label: 'Car loan' })
    await page.getByLabel(FROM).selectOption({ label: 'Fun ($0)' })
    await remove(w, network)
    await isAskedAgain(page, FROM, 'Save as a transfer')
    expect((await w.load()).txns).toHaveLength(1)
  })

  test('on two rows that look like one transfer', async ({ page, backend, person, network }) => {
    const w = await start({ backend, person })
    await add(w, 'Loan Co', -100)
    await add(w, 'Payment', 100, { on: 'Car loan' })
    await signIn(page)
    await activity(page)
    await page.getByRole('link', { name: /^Things to check/ }).click()
    await page.getByLabel(FROM).selectOption({ label: 'Fun ($0)' })
    await remove(w, network)
    await isAskedAgain(page, FROM, "It's one transfer")
    expect((await w.load()).txns.every((t) => t.transferId === null)).toBe(true)
  })
})

test.describe('things to check', () => {
  test('a transfer is accepted, and another turned down for good', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await add(w, 'To savings', -75)
    await add(w, 'From checking', 75, { on: 'Rainy day' })
    await add(w, 'Gift given', -33)
    await add(w, 'Gift received', 33, { on: 'Rainy day' })
    await signIn(page)
    await activity(page)
    await page.getByRole('link', { name: /^Things to check.*2 possible transfers/ }).click()
    // Nothing is joined by looking.
    expect((await w.load()).txns.every((t) => t.transferId === null)).toBe(true)
    await page.getByRole('listitem').filter({ hasText: 'To savings' }).getByRole('button', { name: "It's one transfer" }).click()
    await expect(page.getByText('Saved as one transfer.')).toBeVisible()
    await page.getByRole('listitem').filter({ hasText: 'Gift given' }).getByRole('button', { name: "It isn't" }).click()
    await expect(page.getByText("Kept apart. You won't be asked again.")).toBeVisible()
    await page.reload()
    await expect(heading(page, 'Things to check')).toBeVisible()
    await expect(page.getByText('Is this one transfer?')).toHaveCount(0)
    expect((await w.load()).txns.filter((t) => t.transferId !== null)).toHaveLength(2)
    expect(await loadDismissals(w.db)).toHaveLength(1)
  })

  test('a repeating payment becomes a bill, and another is turned down', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    for (const months of [2, 1, 0]) {
      const date = addMonths(addDays(today, -1), -months)
      await add(w, 'Nimbus Mobile', -45, { job: 'Dining', date })
      await add(w, 'Gym', -20, { job: 'Dining', date })
    }
    await signIn(page)
    await activity(page)
    await page.getByRole('link', { name: /^Things to check/ }).click()
    const nimbus = page.getByRole('listitem').filter({ hasText: 'Nimbus Mobile' })
    await expect(nimbus.getByRole('button', { name: 'Make it a bill' })).toBeVisible()
    await expect(page.locator('main .button:not(.outline, .text)')).toHaveCount(0)
    await expect(page.locator('main .card .card')).toHaveCount(0)
    await nimbus.getByRole('button', { name: 'Make it a bill' }).click()
    await expect(nimbus.getByLabel('How much is it?')).toHaveValue('45')
    await nimbus.getByLabel('Name', { exact: true }).fill('Phone')
    // One form at a time, and what was typed in the other is kept.
    await page.getByRole('listitem').filter({ hasText: 'Gym' }).getByRole('button', { name: 'Make it a bill' }).click()
    await expect(page.getByLabel('How much is it?')).toHaveValue('20')
    await expect(page.locator('main .button:not(.outline, .text)')).toHaveText(['Add this bill'])
    await nimbus.getByRole('button', { name: 'Make it a bill' }).click()
    await expect(nimbus.getByLabel('Name', { exact: true })).toHaveValue('Phone')
    await nimbus.getByRole('checkbox', { name: /^Always put Nimbus Mobile in this bill/ }).check()
    await nimbus.getByRole('button', { name: 'Add this bill' }).click()
    await expect(page.getByText('Phone is a bill now. It has no money yet.')).toBeVisible()
    const l = await w.load()
    const phone = l.jobs.find((j) => j.name === 'Phone')!
    expect(phone).toMatchObject({ kind: 'bill', target: usd(45), repeat: 'monthly', dueDate: addMonths(addDays(today, -1), 1) })
    expect(l.assignments.filter((a) => a.toJobId === phone.id)).toEqual([])
    expect(await loadRules(w.db)).toMatchObject([{ merchant: 'Nimbus Mobile', jobId: phone.id }])
    await button(page, 'Not a bill').click()
    await expect(page.getByText("Not a bill, then. You won't be asked again.")).toBeVisible()
    await page.reload()
    await expect(page.getByText('Nothing to check. Everything has a job.')).toBeVisible()
  })

  test('a repeating payment with a very long name is offered with one short enough to save', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    const name = `Nimbus \u{1F600}${' Mobile And Broadband'.repeat(10)}`
    for (const months of [2, 1, 0]) await add(w, name, -45, { job: 'Dining', date: addMonths(addDays(today, -1), -months) })
    await signIn(page)
    await activity(page)
    await page.getByRole('link', { name: /^Things to check/ }).click()
    await button(page, 'Make it a bill').click()
    const short = [...name].slice(0, 100).join('').trim()
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue(short)
    await button(page, 'Add this bill').click()
    await expect(page.getByText(`${short} is a bill now.`)).toBeVisible()
    expect((await w.load()).jobs.map((j) => j.name)).toContain(short)
  })

  test('a bill made on another device is not made twice', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    for (const months of [2, 1, 0]) await add(w, 'Gym', -20, { job: 'Dining', date: addMonths(addDays(today, -1), -months) })
    await signIn(page)
    await activity(page)
    await page.getByRole('link', { name: /^Things to check/ }).click()
    await button(page, 'Make it a bill').click()
    await dismiss(w.db, { kind: 'repeat', about: 'monthly gym', amount: usd(20) })
    await button(page, 'Add this bill').click()
    await expect(notices(page).getByText("You've already answered that one, here or on another device. Nothing was added.")).toBeVisible()
    await expect(page.getByText('Is this a bill?')).toHaveCount(0)
    expect((await w.load()).jobs.filter((j) => j.kind === 'bill')).toEqual([])
  })

  for (const way of ['together', 'by itself']) {
    test(`a card refund with a job already chosen pays off the old balance first, confirmed ${way}`, async ({ page, backend, person }) => {
      const w = new World({ backend, person })
      await w.account('Everyday', 'checking', usd(1000))
      await w.account('Visa', 'card', usd(-500), usd(500))
      await w.job('Dining', 'spending', {}, usd(100))
      await w.ready()
      await add(w, 'Corner Cafe', 50, { on: 'Visa', job: 'Dining', confirmed: false })
      if (way === 'together') await add(w, 'Lantern Books', 25, { on: 'Visa', job: 'Dining', confirmed: false })
      await signIn(page)
      await activity(page)
      await page.getByRole('link', { name: /^Things to check/ }).click()
      await expect(page.getByText(`${way === 'together' ? '$75' : '$50'} of it comes off the old balance on Visa, so it goes to no job.`)).toBeVisible()
      await button(page, way === 'together' ? 'All 2 are right' : "That's right").click()
      await expect(page.getByText('Nothing to check. Everything has a job.')).toBeVisible()
      expect(await find(w, 'Corner Cafe')).toMatchObject({ confirmed: true, debtPortion: usd(50), splits: [{ jobId: null, amount: usd(50) }] })
      expect([await w.holds('Dining'), await w.free()]).toEqual([usd(100), usd(900)])
    })
  }

  test('one purchase with a job already chosen is asked about once, and two can be confirmed together', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await add(w, 'Corner Cafe', -12.5, { job: 'Dining', confirmed: false })
    await signIn(page)
    await activity(page)
    await page.getByRole('link', { name: /^Things to check/ }).click()
    await expect(button(page, "That's right")).toHaveCount(1)
    await expect(page.getByText(/already chose a job/)).toHaveCount(0)
    await expect(button(page, /(is|are|one's) right$/)).toHaveCount(0)

    await add(w, 'Lantern Books', -20, { job: 'Dining', confirmed: false })
    await page.reload()
    await expect(page.getByText('Your "always do this" rules, or an AI, already chose a job for 2 transactions. Look them over below first.')).toBeVisible()
    // One of them is deleted on another device, so what was asked for is refused and only one is left.
    await deleteTxn(w.db, await find(w, 'Lantern Books'))
    await button(page, 'All 2 are right').click()
    await expect(button(page, "That's right")).toHaveCount(1)
    await expect(page.getByText(/already chose a job/)).toHaveCount(0)
    await expect(page.getByRole('main').getByRole('alert')).toBeVisible()
    await button(page, "That's right").click()
    await expect(page.getByText('Nothing to check. Everything has a job.')).toBeVisible()
    expect(await find(w, 'Corner Cafe')).toMatchObject({ confirmed: true })
  })

  test('the only one with a job already chosen says itself what confirming it does', async ({ page, backend, person }) => {
    const w = new World({ backend, person })
    await w.account('Everyday', 'checking', usd(1000))
    await w.account('Visa', 'card', usd(-500), usd(500))
    await w.job('Dining', 'spending', {}, usd(100))
    await w.ready()
    await add(w, 'Big Shop', -120, { job: 'Dining' })
    await add(w, 'Corner Cafe', 50, { on: 'Visa', job: 'Dining', confirmed: false })
    await signIn(page)
    await activity(page)
    await page.getByRole('link', { name: /^Things to check/ }).click()
    const refund = page.getByRole('listitem').filter({ hasText: 'Corner Cafe' })
    await expect(refund).toContainText('$50 of it comes off the old balance on Visa, so it goes to no job.')
    await expect(refund).toContainText('Dining will be overspent by $20.')
  })

  for (const which of ['newest', 'oldest']) {
    test(`the only one with a job already chosen, the ${which} from its merchant, is confirmed without the others`, async ({ page, backend, person }) => {
      const w = await everyday({ backend, person })
      const [withJob, without] = which === 'newest' ? [0, -3] : [-3, 0]
      await add(w, 'Corner Cafe', -12.5, { job: 'Dining', confirmed: false, date: addDays(today, withJob) })
      await add(w, 'Corner Cafe', -7.5, { date: addDays(today, without) })
      await signIn(page)
      await activity(page)
      await page.getByRole('link', { name: /^Things to check/ }).click()
      const cafe = page.getByRole('listitem').filter({ hasText: 'Corner Cafe' })
      await expect(cafe.getByRole('button', { name: 'Save' })).toBeVisible()
      await expect(page.getByText('Your "always do this" rules, or an AI, already chose a job for 1 transaction. Look it over below first.')).toBeVisible()
      await expect(button(page, "That's right")).toHaveCount(0)

      // It is changed on another device, so what was asked for is refused, and that is said once.
      const before = (await w.load()).txns.find((t) => t.amount === usd(-12.5))!
      await updateTxn(w.db, before.id, { description: 'Corner Cafe 2' }, before)
      await button(page, "That one's right").click()
      await expect(page.getByRole('main').getByRole('alert')).toHaveCount(1)
      await button(page, "That one's right").click()
      await expect(page.getByText('1 transaction confirmed.')).toBeVisible()
      await expect(page.getByText(/already chose a job/)).toHaveCount(0)
      await expect(cafe.getByRole('button', { name: 'Save' })).toBeVisible()
      const { txns } = await w.load()
      expect(txns.find((t) => t.id === before.id)).toMatchObject({ confirmed: true, splits: [{ jobId: w.jobs.Dining, amount: usd(-12.5) }] })
      expect(txns.find((t) => t.amount === usd(-7.5))).toMatchObject({ splits: [{ jobId: null, amount: usd(-7.5) }] })
    })
  }

  test('what confirming the only one with a job does is said once, when its merchant has others', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    // $200 of it pays the card's new charges.
    await add(w, 'Corner Cafe', 250, { on: 'Visa', job: 'Dining', confirmed: false })
    await add(w, 'Corner Cafe', 25, { confirmed: false, date: addDays(today, -3) })
    await signIn(page)
    await activity(page)
    await page.getByRole('link', { name: /^Things to check/ }).click()
    await expect(button(page, "That one's right")).toBeVisible()
    await expect(page.getByText('$50 of it comes off the old balance on Visa, so it goes to no job.')).toHaveCount(1)
    await button(page, "That one's right").click()
    await expect(page.getByText('1 transaction confirmed.')).toBeVisible()
    const { txns } = await w.load()
    expect(txns.map((t) => [t.amount, t.confirmed]).sort()).toEqual([[usd(25), false], [usd(250), true]])
  })

  test('the only one with a job already chosen can be confirmed before its own row is shown', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    for (let i = 1; i <= 20; i++) await add(w, `Shop ${i}`, -1)
    await add(w, 'Corner Cafe', -12.5, { job: 'Dining', confirmed: false, date: addDays(today, -3) })
    await signIn(page)
    await activity(page)
    await page.getByRole('link', { name: /^Things to check/ }).click()
    await expect(page.getByText('Showing 20 of 21 groups.')).toBeVisible()
    await expect(button(page, "That one's right")).toBeVisible()
    await button(page, 'Show more').click()
    await expect(button(page, "That's right")).toHaveCount(1)
    await expect(button(page, "That one's right")).toHaveCount(0)
  })

  test.describe('confirming them together, refused because another device got there first, is always said, and once', () => {
    const CHANGED = 'Something has changed since, so nothing was done.'
    /** Says on another device that the jobs these have are right. */
    const settle = async (w: World, ...merchants: string[]) => {
      const { txns } = await w.load()
      await giveJobs(w.db, txns.filter((t) => merchants.includes(t.merchant)).map((txn) => ({ txn, splits: txn.splits })))
    }
    const open = async (page: Page) => {
      await signIn(page)
      await activity(page)
      await page.getByRole('link', { name: /^Things to check/ }).click()
      await expect(heading(page, 'Things to check')).toBeFocused()
    }
    const alerts = (page: Page) => page.getByRole('main').getByRole('alert')
    const saysOnce = async (page: Page, words = CHANGED) => {
      await expect(alerts(page)).toHaveText([words])
      await expect(alerts(page)).toBeInViewport()
      await expect(page.getByText(words)).toHaveCount(1)
    }
    const together = (page: Page) => button(page, /^(That one's|All \d+ are) right$/)
    /** One with its job and one without, from the same merchant. */
    const mixed = async (w: World) => {
      await add(w, 'Corner Cafe', -12.5, { job: 'Dining', confirmed: false })
      await add(w, 'Corner Cafe', -7.5, { date: addDays(today, -3) })
    }

    test('with one of them, whose merchant has another still to be given a job', async ({ page, backend, person }) => {
      const w = await everyday({ backend, person })
      await mixed(w)
      await open(page)
      const { txns } = await w.load()
      await giveJobs(w.db, txns.filter((t) => t.amount === usd(-12.5)).map((txn) => ({ txn, splits: txn.splits })))
      await button(page, "That one's right").click()
      await expect(together(page)).toHaveCount(0)
      await saysOnce(page)
      expect(await faultsAtEveryWidth(page)).toEqual({})

      // It is about the last try only, so it goes with the next one.
      await page.getByLabel('Job', { exact: true }).selectOption({ label: 'Dining ($87.50)' })
      await button(page, 'Save').click()
      await expect(page.getByText('Corner Cafe: saved.')).toBeVisible()
      await expect(alerts(page)).toHaveCount(0)
    })

    test('with every one of them, and others still to be given a job', async ({ page, backend, person }) => {
      const w = await everyday({ backend, person })
      await add(w, 'Corner Cafe', -12.5, { job: 'Dining', confirmed: false })
      await add(w, 'Lantern Books', -20, { job: 'Dining', confirmed: false })
      await add(w, 'Big Shop', -5)
      await open(page)
      await settle(w, 'Corner Cafe', 'Lantern Books')
      await button(page, 'All 2 are right').click()
      await expect(together(page)).toHaveCount(0)
      await saysOnce(page)
    })

    test('with one of them, and nothing left to check', async ({ page, backend, person }) => {
      const w = await everyday({ backend, person })
      await mixed(w)
      await open(page)
      const { txns } = await w.load()
      await giveJobs(w.db, txns.map((txn) => ({ txn, splits: [{ jobId: w.jobs.Dining!, amount: txn.amount }] })))
      await button(page, "That one's right").click()
      await expect(page.getByText('Nothing to check. Everything has a job.')).toBeVisible()
      await saysOnce(page)
      expect(await faultsAtEveryWidth(page)).toEqual({})
    })

    for (const how of ['confirmed', 'deleted']) {
      test(`with every one of them ${how}, and nothing left to check`, async ({ page, backend, person }) => {
        const w = await everyday({ backend, person })
        await add(w, 'Corner Cafe', -12.5, { job: 'Dining', confirmed: false })
        await add(w, 'Lantern Books', -20, { job: 'Dining', confirmed: false })
        await open(page)
        if (how === 'confirmed') await settle(w, 'Corner Cafe', 'Lantern Books')
        else for (const name of ['Corner Cafe', 'Lantern Books']) await deleteTxn(w.db, await find(w, name))
        await button(page, 'All 2 are right').click()
        await expect(page.getByText('Nothing to check. Everything has a job.')).toBeVisible()
        await saysOnce(page, how === 'confirmed' ? CHANGED : "That couldn't be found. It may have been deleted.")
      })
    }

    test('with every one of them, and only a transfer left to ask about', async ({ page, backend, person }) => {
      const w = await everyday({ backend, person })
      await add(w, 'Corner Cafe', -12.5, { job: 'Dining', confirmed: false })
      await add(w, 'Lantern Books', -20, { job: 'Dining', confirmed: false })
      await add(w, 'To savings', -50)
      await add(w, 'From checking', 50, { on: 'Rainy day' })
      await open(page)
      await settle(w, 'Corner Cafe', 'Lantern Books')
      await button(page, 'All 2 are right').click()
      await expect(page.getByRole('heading', { name: 'What was it for?' })).toHaveCount(0)
      await saysOnce(page)
      await button(page, "It's one transfer").click()
      await expect(page.getByText('Saved as one transfer.')).toBeVisible()
      await expect(alerts(page)).toHaveCount(0)
    })

    test('with two or more left, and again when one merchant is then refused too, or was before', async ({ page, backend, person }) => {
      const w = await everyday({ backend, person })
      for (const name of ['Corner Cafe', 'Lantern Books', 'Big Shop']) await add(w, name, -5, { job: 'Dining', confirmed: false })
      const change = async (name: string, description: string) => {
        const before = await find(w, name)
        await updateTxn(w.db, before.id, { description }, before)
      }
      const shop = page.getByRole('listitem').filter({ hasText: 'Big Shop' })
      await open(page)
      await change('Big Shop', 'Big Shop 2')
      await button(page, 'All 3 are right').click()
      await saysOnce(page)
      await expect(shop.getByRole('alert')).toHaveCount(0)

      await change('Big Shop', 'Big Shop 3')
      await shop.getByRole('button', { name: "That's right" }).click()
      await expect(shop.getByRole('alert')).toBeVisible()
      await saysOnce(page)

      await settle(w, 'Corner Cafe', 'Lantern Books')
      await button(page, 'All 3 are right').click()
      await expect(together(page)).toHaveCount(0)
      await expect(shop.getByRole('alert')).toHaveCount(0)
      await saysOnce(page)
      await shop.getByRole('button', { name: "That's right" }).click()
      await expect(page.getByText('Nothing to check. Everything has a job.')).toBeVisible()
      await expect(alerts(page)).toHaveCount(0)
    })
  })

  test('a job that is overspent is offered with a real minus', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await add(w, 'Big Shop', -383.71, { job: 'Dining' })
    await add(w, 'Corner Cafe', -12.5)
    await signIn(page)
    await activity(page)
    await page.getByRole('link', { name: /^Things to check/ }).click()
    await expect(page.getByLabel('Job', { exact: true }).locator('option', { hasText: 'Dining' })).toHaveText('Dining (\u2212$283.71)')
  })

  test('purchases from one merchant get their job together', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await add(w, 'Corner Cafe', -12.5)
    await add(w, 'Corner Cafe', -7.5, { date: addDays(today, -3) })
    await signIn(page)
    await activity(page)
    await page.getByRole('link', { name: /^Things to check/ }).click()
    await expect(page.getByText(/^2 purchases, the last on/)).toBeVisible()
    await page.getByLabel('Job', { exact: true }).selectOption({ label: 'Dining ($100)' })
    await page.getByRole('checkbox', { name: 'Always do this for Corner Cafe' }).check()
    await button(page, 'Save').click()
    await expect(page.getByText('Nothing to check. Everything has a job.')).toBeVisible()
    expect(await w.holds('Dining')).toBe(usd(80))
    expect(await loadRules(w.db)).toHaveLength(1)
  })

  for (const way of ['together', 'by merchant']) {
    test(`hundreds of rows confirmed ${way} are saved in steps, and it says so when a later one is refused`, async ({ page, backend, person }) => {
      const w = await everyday({ backend, person })
      const rows = Array.from({ length: 620 }, (_, i): NewTxn => ({
        accountId: w.accounts.Everyday!, date: addDays(today, i < 610 ? -2 : -1), amount: -1, description: 'Corner Cafe', merchant: 'Corner Cafe', confirmed: false, counted: true,
        splits: [{ jobId: w.jobs.Dining!, amount: -1 }],
      }))
      await addTxns(w.db, rows, crypto.randomUUID())
      const sent: number[] = []
      page.on('request', (r) => void (r.method() === 'POST' && r.url().endsWith('/rpc/give_jobs') && sent.push(r.postDataJSON().p_rows.length)))
      const left = async () => (await w.load()).txns.filter((t) => !t.confirmed).length
      await signIn(page)
      await activity(page)
      await page.getByRole('link', { name: /^Things to check/ }).click()
      const confirm = (n: number) => button(page, way === 'together' ? `All ${n} are right` : "That's right")
      await expect(confirm(620)).toBeVisible()
      // One of the last rows is changed on another device.
      const last = (await w.load()).txns.find((t) => t.date === addDays(today, -1))!
      await updateTxn(w.db, last.id, { description: 'Corner Cafe 2' }, last)
      await confirm(620).click()
      await expect(page.getByRole('alert')).toContainText('Only part of that was saved. Something in the rest has changed.')
      expect([sent, await left()]).toEqual([[500, 120], 120])
      await confirm(120).click()
      await expect(page.getByText('Nothing to check. Everything has a job.')).toBeVisible()
      expect([sent, await left()]).toEqual([[500, 120, 120], 0])
    })
  }
})

test('everything fits, with long names and large amounts', async ({ page, backend, person }) => {
  const w = await everyday({ backend, person })
  const long = 'Supercalifragilisticexpialidociousmerchantname and a great many more words'
  await w.job(long, 'spending')
  await add(w, long, -9_999_999.99, { job: long })
  await add(w, `${long} 2`, -1_234_567.89)
  await add(w, 'Payroll', 9_999_999.99)
  await signIn(page)
  await activity(page)
  const filters = button(page, 'Filters')
  if (await filters.isVisible()) await filters.click()
  await button(page, 'Add').click()
  await button(page, 'Split it between jobs').click()
  expect(await faults(page), 'Activity').toEqual([])
  await page.getByRole('link', { name: /^Things to check/ }).click()
  await expect(heading(page, 'Things to check')).toBeVisible()
  expect(await faults(page), 'Things to check').toEqual([])
  await page.getByRole('link', { name: 'Activity', exact: true }).first().click()
  await row(page, long).first().click()
  await button(page, 'Edit').click()
  expect(await faults(page), 'a transaction').toEqual([])
})
