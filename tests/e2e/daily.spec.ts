import type { Page } from '@playwright/test'
import { addDays, addMonths, firstOfNextMonth, formatDay } from '../../core/src/dates.js'
import { billStatus } from '../../core/src/shortfall.js'
import { updateAccount } from '../../data/accounts.js'
import { removeJob } from '../../data/jobs.js'
import { markBillPaid, updateJob } from '../../data/writes.js'
import { faults, faultsAtEveryWidth, setTextSize } from './faults.js'
import { expect, giveAll, heading, notices, signIn, test } from './fixtures.js'
import { today, usd, World, type Where } from './world.js'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const isWide = (page: Page) => page.viewportSize()!.width >= 900
const comeBack = (page: Page) => page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')))

/** $1,000 in checking; Groceries holds $300 of $480, Dining $100. $600 is free. */
async function everyday(where: Where): Promise<World> {
  const w = new World(where)
  await w.account('Everyday', 'checking', usd(1000))
  await w.job('Groceries', 'spending', { target: usd(480) }, usd(300))
  await w.job('Dining', 'spending', {}, usd(100))
  await w.ready()
  return w
}

const openJob = async (page: Page, name: string) => {
  await page.getByRole('navigation').getByRole('link', { name: 'Jobs' }).click()
  await page.getByRole('main').getByRole('link', { name: new RegExp(`^${name}`) }).first().click()
  await expect(heading(page, name)).toBeFocused()
}

test.describe('moving money', () => {
  test('between jobs, from the job it goes to', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await signIn(page)
    await openJob(page, 'Dining')
    await button(page, 'Put money in').click()
    await expect(page.getByRole('heading', { name: 'Put money in' })).toBeFocused()
    await expect(page.getByLabel('To', { exact: true })).toHaveValue(w.jobs.Dining!)
    await page.getByLabel('From', { exact: true }).selectOption({ label: 'Groceries ($300)' })
    await page.getByLabel('Amount', { exact: true }).fill('45.50')
    await button(page, 'Move money').click()
    await expect(page.getByText('Money moved.')).toBeVisible()
    await expect(button(page, 'Put money in')).toBeFocused()
    await expect(page.getByText('In from Groceries')).toBeVisible()
    expect([await w.holds('Dining'), await w.holds('Groceries'), await w.free()]).toEqual([usd(145.5), usd(254.5), usd(600)])
  })

  test('out of a job, back to no job yet', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await signIn(page)
    await openJob(page, 'Groceries')
    await button(page, 'Take money out').click()
    await giveAll(page, 'No job yet')
    await expect(page.getByText('Money moved.')).toBeVisible()
    await expect(button(page, 'Take money out')).toHaveCount(0)
    expect([await w.holds('Groceries'), await w.free()]).toEqual([0, usd(900)])
  })

  test('is refused above what is there, and keeps what was typed', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await signIn(page)
    await openJob(page, 'Dining')
    await button(page, 'Take money out').click()
    await page.getByLabel('To', { exact: true }).selectOption({ label: 'Groceries' })
    await page.getByLabel('Amount', { exact: true }).fill('100.01')
    await button(page, 'Move money').click()
    await expect(page.getByText('There is $100 to move.')).toBeVisible()
    await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('100.01')
    expect((await w.load()).assignments).toHaveLength(2)
  })

  test('opens its form straight under the job, and leaves one filled button', async ({ page, backend, person }) => {
    await everyday({ backend, person })
    await signIn(page)
    await openJob(page, 'Groceries')
    await expect(page.locator('.figure')).toHaveText('$300.00 in this job')
    await expect(button(page, 'Put money in')).toHaveClass('button')
    await expect(button(page, 'Take money out')).toHaveClass('button outline')
    await button(page, 'Put money in').click()
    await expect(button(page, 'Put money in')).toHaveClass('button outline')
    await expect(page.locator('.card:has(.figure) + .panel')).toBeVisible()
    const [from, to] = [await page.getByLabel('From', { exact: true }).boundingBox(), await page.getByLabel('To', { exact: true }).boundingBox()]
    expect(to!.y).toBeGreaterThan(from!.y + from!.height)
    expect(await faults(page)).toEqual([])
  })

  test('keeps what was typed when the window changes width', async ({ page, backend, person }) => {
    await everyday({ backend, person })
    await signIn(page)
    await openJob(page, 'Groceries')
    await button(page, 'Put money in').click()
    await page.getByLabel('Amount', { exact: true }).fill('12.50')
    for (const width of [1280, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 })
      await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('12.50')
    }
  })

  test('says what moved in and out with a sign', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await w.assign('Groceries', 'Dining', usd(20))
    await signIn(page)
    await openJob(page, 'Groceries')
    await expect(page.getByRole('listitem').filter({ hasText: 'Out to Dining' })).toContainText('−$20.00')
  })
})

test.describe('an overspent job', () => {
  test('is covered from another job, which gives the free money back', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await w.spend('Dining', usd(138))
    expect(await w.free()).toBe(usd(562))
    await signIn(page)
    await expect(page.getByRole('link', { name: /^Dining −\$38\.00 Overspent$/ })).toBeVisible()
    await page.getByRole('link', { name: 'Cover it: Dining' }).click()
    await expect(heading(page, 'Dining')).toBeVisible()
    await button(page, 'Cover $38').click()
    await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('38')
    await page.getByLabel('From', { exact: true }).selectOption({ label: 'Groceries ($300)' })
    await button(page, 'Move money').click()
    await expect(page.getByText('Covered.')).toBeVisible()
    await expect(button(page, /^Cover/)).toHaveCount(0)
    // Its button has gone, so focus goes to the title.
    await expect(heading(page, 'Dining')).toBeFocused()
    expect([await w.holds('Dining'), await w.holds('Groceries'), await w.free()]).toEqual([0, usd(262), usd(600)])
  })

  test('covered only in part says what is still missing', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await w.spend('Dining', usd(138))
    await signIn(page)
    await openJob(page, 'Dining')
    await expect(button(page, 'Put money in')).toHaveClass('button outline')
    await button(page, 'Cover $38').click()
    await page.getByLabel('Amount', { exact: true }).fill('10')
    await button(page, 'Move money').click()
    await expect(page.getByText("Money moved. It's still overspent by $28.")).toBeVisible()
    await expect(page.locator('p[role=status]')).toHaveClass(/warning/)
    await expect(page.getByText('Covered.')).toHaveCount(0)
    expect(await w.holds('Dining')).toBe(usd(-28))
  })

  test('never says it is still overspent when what it holds now cannot be loaded', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await w.spend('Dining', usd(138))
    await signIn(page)
    await openJob(page, 'Dining')
    await button(page, 'Cover $38').click()
    let isDown = true
    await page.route(/rest\/v1\/transactions/, (route) => (isDown ? route.abort('connectionfailed') : route.fallback()))
    await button(page, 'Move money').click()
    // Loading is tried a few times before it is given up.
    await expect(page.getByRole('main').getByText(/^Money moved\./)).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText(/still overspent/)).toHaveCount(0)
    expect(await w.holds('Dining')).toBe(0)
    isDown = false
    await button(page, 'Try again').first().click()
    await expect(page.getByText('Covered.')).toBeVisible()
  })

  test('can be covered with no free money left, from no job yet', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await w.spend('Dining', usd(138))
    await w.assign(null, 'Groceries', usd(562))
    await signIn(page)
    await openJob(page, 'Dining')
    await button(page, 'Cover $38').click()
    await button(page, 'Move money').click()
    await expect(page.getByText('Covered.')).toBeVisible()
    expect([await w.holds('Dining'), await w.free()]).toEqual([0, 0])
  })

  test('in Jobs has a way to cover it beside the way to open it', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await w.spend('Dining', usd(138))
    await signIn(page)
    await page.getByRole('navigation').getByRole('link', { name: 'Jobs' }).click()
    const main = page.getByRole('main')
    await expect(main.getByRole('link', { name: /^Dining −\$38\.00 Overspent$/ })).toBeVisible()
    await expect(main.getByRole('link', { name: /^Groceries \$300\.00 of \$480 a month$/ })).toBeVisible()
    await expect(main.getByRole('heading', { level: 2 })).toHaveText(['Spending'])
    await expect(main.getByText('$562 has no job yet')).toHaveCount(1)
    expect(await faults(page)).toEqual([])
    await main.getByRole('link', { name: 'Cover it: Dining' }).click()
    await expect(heading(page, 'Dining')).toBeFocused()
  })
})

test.describe('leftover money after setup', () => {
  test('is given jobs one at a time, by choice, or all at once', async ({ page, backend, person }, { project }) => {
    const w = await everyday({ backend, person })
    await w.job('Phone', 'bill', { target: usd(65), dueDate: addDays(today, 5), repeat: 'monthly' })
    await signIn(page)
    await expect(heading(page, '$600 has no job yet')).toBeVisible()
    await page.getByRole('main').getByRole('link', { name: 'Give it a job' }).click()
    await expect(heading(page, 'Give your money jobs')).toBeFocused()
    await expect(page.getByText(/Phone is due .* and is \$65 short/)).toBeVisible()
    const row = button(page, /^Give \$65 to Phone/)
    await expect(row).toHaveText(/^Phone is due .* and is \$65 short\s*\$65\.00$/)
    await expect(page.getByText('Tap one to place it. Nothing moves until you do.')).toBeVisible()
    const { height } = (await row.boundingBox())!
    if (project.name === 'phone') expect(height).toBeGreaterThanOrEqual(56)
    else expect(Math.round(height)).toBe(50)
    await expect(button(page, 'Place them all for me')).toHaveClass('button outline')
    expect(await faults(page)).toEqual([])
    // Looking changes nothing.
    expect(await w.free()).toBe(usd(600))
    await button(page, /^Give \$65 to Phone/).click()
    await expect(page.getByText('$535 has no job yet')).toBeVisible()
    await page.getByLabel('To', { exact: true }).selectOption({ label: 'Dining' })
    await page.getByLabel('Amount', { exact: true }).fill('35')
    await button(page, 'Move money').click()
    await expect(page.getByText('$500 has no job yet')).toBeVisible()
    expect([await w.holds('Phone'), await w.holds('Dining')]).toEqual([usd(65), usd(135)])
    await page.getByRole('link', { name: 'Leave $500 for later' }).click()
    await expect(heading(page, '$500 has no job yet')).toBeVisible()
  })

  test('is all placed as suggested', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await w.job('Phone', 'bill', { target: usd(65), dueDate: addDays(today, 5), repeat: 'monthly' })
    await w.job('Fund', 'goal', { target: usd(5000) })
    await signIn(page)
    await page.getByRole('main').getByRole('link', { name: 'Give it a job' }).click()
    await button(page, 'Place them all for me').click()
    await expect(page.getByText('All your money has a job')).toBeVisible()
    expect([await w.holds('Phone'), await w.free()]).toEqual([usd(65), 0])
  })

  test('is offered twice for one job without leaving old offers behind', async ({ page, backend, person }) => {
    // Late in the month a spending job can be short for this month and for the next.
    const late = addDays(firstOfNextMonth(today), -5)
    await page.clock.setFixedTime(`${late > today ? late : today}T18:00:00Z`)
    const w = new World({ backend, person })
    await w.account('Everyday', 'checking', usd(2000))
    await w.job('Groceries', 'spending', { target: usd(480) }, usd(300))
    await w.spend('Groceries', usd(100))
    await w.job('Phone', 'bill', { target: usd(65), dueDate: addDays(late, 2), repeat: 'monthly' })
    await w.job('Rent', 'bill', { target: usd(700), dueDate: addDays(late, 6), repeat: 'monthly' })
    await w.ready()
    await signIn(page)
    await page.getByRole('main').getByRole('link', { name: 'Give it a job' }).click()
    const groceries = button(page, /to Groceries/)
    await expect(groceries).toHaveCount(2)
    await button(page, /^Give \$65 to Phone/).click()
    await expect(button(page, /to Phone/)).toHaveCount(0)
    await expect(groceries).toHaveCount(2)
    await button(page, /^Give \$180 to Groceries/).click()
    await expect(groceries).toHaveCount(1)
    await expect(groceries).toBeEnabled()
    await expect(button(page, /^Give \$180 to Groceries/)).toHaveCount(0)
  })

  test('with every job archived leads to adding one, and offers no form with nowhere to go', async ({ page, backend, person }) => {
    const w = new World({ backend, person })
    await w.account('Everyday', 'checking', usd(50))
    await w.job('Old trip', 'goal')
    await updateJob(w.db, w.jobs['Old trip']!, { archived: true }, { today: w.today })
    await w.ready()
    await signIn(page)
    await page.getByRole('main').getByRole('link', { name: 'Give it a job' }).click()
    await expect(page.getByText('All your jobs are archived')).toBeVisible()
    await expect(page.getByLabel('To', { exact: true })).toHaveCount(0)
    await page.getByRole('link', { name: 'Add a job', exact: true }).click()
    await expect(heading(page, 'Jobs')).toBeFocused()
  })

  test('with no jobs leads to adding one', async ({ page, backend, person }) => {
    const w = new World({ backend, person })
    await w.account('Everyday', 'checking', usd(50))
    await w.ready()
    await signIn(page)
    await page.getByRole('main').getByRole('link', { name: 'Give it a job' }).click()
    await page.getByRole('link', { name: 'Add a job', exact: true }).click()
    await button(page, 'Add a job').click()
    await page.getByLabel('Name', { exact: true }).fill('Haircuts')
    await button(page, 'Add job').click()
    await expect(page.getByRole('link', { name: /^Haircuts/ })).toBeVisible()
    await expect(button(page, 'Add a job')).toBeFocused()
  })
})

test.describe('figures that changed on another device', () => {
  const CHANGED = 'The figures have changed'

  test('refuse a suggestion accepted a second time, and show what is there now', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await signIn(page)
    await page.getByRole('main').getByRole('link', { name: 'Give it a job' }).click()
    await expect(button(page, /^Give \$180 to Groceries/)).toBeVisible()
    await w.assign(null, 'Groceries', usd(180))
    await button(page, /^Give \$180 to Groceries/).click()
    await expect(notices(page).getByText(CHANGED)).toBeVisible()
    await expect(page.getByText('$420 has no job yet')).toBeVisible()
    expect([await w.holds('Groceries'), await w.free()]).toEqual([usd(480), usd(420)])
  })

  test('refuse a move, keeping the form, which can then be sent again', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await signIn(page)
    await openJob(page, 'Dining')
    await button(page, 'Put money in').click()
    await page.getByLabel('From', { exact: true }).selectOption({ label: 'Groceries ($300)' })
    await page.getByLabel('Amount', { exact: true }).fill('50')
    await w.assign('Groceries', null, usd(100))
    await button(page, 'Move money').click()
    await expect(page.getByRole('alert')).toContainText(CHANGED)
    await expect(page.getByLabel('From', { exact: true })).toHaveValue(w.jobs.Groceries!)
    await expect(page.getByLabel('To', { exact: true })).toHaveValue(w.jobs.Dining!)
    await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('50')
    await expect(page.getByRole('option', { name: 'Groceries ($200)' })).toBeAttached()
    expect(await w.holds('Dining')).toBe(usd(100))
    await button(page, 'Move money').click()
    await expect(page.getByText('Money moved.')).toBeVisible()
    expect([await w.holds('Dining'), await w.holds('Groceries')]).toEqual([usd(150), usd(150)])
  })

  test('show what a chosen job really holds once it is overspent', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await signIn(page)
    await openJob(page, 'Groceries')
    await button(page, 'Put money in').click()
    await page.getByLabel('From', { exact: true }).selectOption({ label: 'Dining ($100)' })
    await w.spend('Dining', usd(138))
    await comeBack(page)
    await expect(page.getByLabel('From', { exact: true }).locator('option:checked')).toHaveText('Dining (\u2212$38)')
    await expect(page.getByLabel('From', { exact: true })).toHaveValue(w.jobs.Dining!)
  })

  test('refuse archiving a job that has been given money', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await w.job('Gifts', 'spending')
    await signIn(page)
    await openJob(page, 'Gifts')
    await button(page, 'Archive').click()
    await expect(page.getByText("There's no money in it")).toBeVisible()
    await w.assign(null, 'Gifts', usd(200))
    await button(page, 'Archive it').click()
    await expect(page.getByRole('alert')).toContainText(CHANGED)
    await expect(button(page, 'Free $200 and archive')).toBeVisible()
    expect((await w.find('Gifts')).archived).toBe(false)
  })

  test('refuse covering what is already covered', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await w.spend('Dining', usd(138))
    await signIn(page)
    await openJob(page, 'Dining')
    await button(page, 'Cover $38').click()
    await w.assign(null, 'Dining', usd(38))
    await button(page, 'Move money').click()
    await expect(page.getByRole('alert')).toContainText(CHANGED)
    await expect(page.getByText("It isn't overspent any more.")).toBeVisible()
    expect(await w.holds('Dining')).toBe(0)
  })

  test('refuse placing everything', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await w.job('Phone', 'bill', { target: usd(65), dueDate: addDays(today, 5), repeat: 'monthly' })
    await signIn(page)
    await page.getByRole('main').getByRole('link', { name: 'Give it a job' }).click()
    await expect(button(page, /^Give \$65 to Phone/)).toBeVisible()
    await w.assign(null, 'Groceries', usd(180))
    await button(page, 'Place them all for me').click()
    await expect(page.getByRole('alert')).toContainText(CHANGED)
    expect([await w.holds('Phone'), await w.holds('Groceries')]).toEqual([0, usd(480)])
  })
})

test.describe('a save that stops part way', () => {
  const PART = 'Only part of that was saved'
  async function threeBills(where: Where) {
    const w = await everyday(where)
    for (const [i, name] of ['Phone', 'Water', 'Power'].entries()) {
      await w.job(name, 'bill', { target: usd(65), dueDate: addDays(today, i + 2), repeat: 'monthly' })
    }
    return w
  }

  test('says so, with the reason, when a later step is refused', async ({ page, backend, person }) => {
    const w = await threeBills({ backend, person })
    await signIn(page)
    await page.getByRole('main').getByRole('link', { name: 'Give it a job' }).click()
    await expect(button(page, /to Water/)).toBeVisible()
    await removeJob(w.db, w.jobs.Water!)
    await button(page, 'Place them all for me').click()
    await expect(page.getByRole('alert')).toContainText(PART)
    await expect(page.getByRole('alert')).toContainText("couldn't be found")
    expect(await w.holds('Phone')).toBe(usd(65))
  })

  test('says so across the app once its form has closed', async ({ page, backend, person, network }) => {
    const w = await threeBills({ backend, person })
    await signIn(page)
    await page.getByRole('main').getByRole('link', { name: 'Give it a job' }).click()
    await expect(button(page, /to Water/)).toBeVisible()
    await removeJob(w.db, w.jobs.Water!)
    const release = network.hold('/rpc/assign_money')
    await button(page, 'Place them all for me').click()
    await page.getByRole('navigation').getByRole('link', { name: 'Accounts' }).click()
    await expect(heading(page, 'Accounts')).toBeVisible()
    release('sent')
    const notice = notices(page)
    await expect(notice).toContainText('Only part of your last change was saved')
    await expect(notice).toContainText("couldn't be found")
    await expect(notice).not.toContainText("wasn't saved")
    expect(await w.holds('Phone')).toBe(usd(65))
  })

  test('says so when money was freed but the job was not archived', async ({ page, backend, person, network }) => {
    const w = await everyday({ backend, person })
    await signIn(page)
    await openJob(page, 'Dining')
    await button(page, 'Archive').click()
    const release = network.hold('/rpc/archive_job')
    await button(page, 'Free $100 and archive').click()
    await expect.poll(() => w.holds('Dining')).toBe(0)
    await w.assign(null, 'Dining', usd(20))
    release('sent')
    await expect(page.getByRole('alert')).toContainText(PART)
    await expect(page.getByRole('alert')).toContainText('figures')
    await expect(button(page, 'Free $20 and archive')).toBeVisible()
    expect((await w.find('Dining')).archived).toBe(false)
  })
})

test.describe('more assigned than there is', () => {
  test('says how much no job can give back', async ({ page, backend, person }) => {
    const w = new World({ backend, person })
    await w.account('Everyday', 'checking', usd(1000))
    await w.account('Visa', 'card', 0)
    await w.job('Trip', 'goal', { target: usd(2000) }, usd(100))
    await w.spend(null, usd(1500), 'Visa')
    await w.ready()
    await signIn(page)
    await expect(heading(page, "You're $600 short")).toBeVisible()
    await expect(page.getByText('Your jobs can give back $100.')).toBeVisible()
    await expect(page.getByText('new card charges are $500 more than your cash')).toBeVisible()
    await expect(page.getByText(/hold \$600/)).toHaveCount(0)
    await button(page, /^Take \$100 back from Trip/).click()
    await expect(heading(page, "You're $500 short")).toBeVisible()
  })

  test('says so, and takes it back from the job core suggests', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await w.job('Trip', 'goal', { target: usd(2000) }, usd(600))
    await w.spend(null, usd(200))
    await signIn(page)
    await expect(heading(page, "You've assigned $200 more than you have")).toBeVisible()
    expect(await faults(page)).toEqual([])
    await expect(button(page, /^Take \$200 back from Trip/)).toContainText('$200.00')
    await button(page, /^Take \$200 back from Trip/).click()
    await expect(heading(page, 'All your money has a job')).toBeVisible()
    expect([await w.holds('Trip'), await w.free()]).toEqual([usd(400), 0])
  })

  test('on Give it is said in one panel with where to take it back from, and the map is in the next', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await w.job('Trip', 'goal', { target: usd(2000) }, usd(100))
    await w.assign(null, 'Groceries', usd(500))
    await w.spend(null, usd(200))
    await signIn(page)
    await expect(heading(page, "You've assigned $200 more than you have")).toBeVisible()
    await page.goto('/give')
    const panel = page.locator('.card', { has: page.locator('.standing') })
    await expect(panel).toContainText("You've assigned $200 more than you have")
    await expect(panel.getByText('Tap one to take the money back. Nothing moves until you do.')).toBeVisible()
    // As on Home: only the icon is red.
    const colors = await panel.locator('.standing').evaluate((e) => [e.querySelector('span')!, e.querySelector('svg')!, document.body].map((part) => getComputedStyle(part).color))
    expect(colors[0]).toBe(colors[2])
    expect(colors[1]).not.toBe(colors[2])
    await expect(button(page, /^Take \$100 back from Trip/)).toHaveText(/^Trip can give back \$100\s*\$100\.00$/)
    await expect(panel.locator('.money-map')).toHaveCount(0)
    await expect(page.locator('.card > .money-map')).toHaveCount(1)
    expect(await faults(page)).toEqual([])
    const all = button(page, 'Take it all back')
    await expect(all).toHaveClass('button')
    await expect(page.locator('main .button:not(.outline, .text)')).toHaveCount(1)
    await all.click()
    await expect(page.locator('.standing')).toHaveText('All your money has a job')
    await expect(panel.locator('.money-map')).toHaveCount(1)
    expect(await w.free()).toBe(0)
  })

  test('says it is short when no job holds anything to take back', async ({ page, backend, person }) => {
    const w = new World({ backend, person })
    await w.account('Visa', 'card', usd(-500))
    await w.ready()
    await signIn(page)
    await expect(heading(page, "You're $500 short")).toBeVisible()
    await expect(page.getByText('No job holds money to take back')).toBeVisible()
    await page.getByRole('navigation').getByRole('link', { name: 'Jobs' }).click()
    await expect(page.getByText("You're $500 short")).toBeVisible()
    await expect(page.getByRole('link', { name: 'Sort it out' })).toHaveCount(0)
  })
})

test.describe('a bill', () => {
  const due = addDays(today, 10)
  const day = (date: string) => formatDay(date, today)
  async function withRent(where: Where) {
    const w = await everyday(where)
    await w.job('Rent', 'bill', { target: usd(500), dueDate: due, repeat: 'monthly' }, usd(500))
    return w
  }

  test('edited shows its next due date at once', async ({ page, backend, person }) => {
    const w = await withRent({ backend, person })
    await signIn(page)
    await openJob(page, 'Rent')
    await expect(page.getByText(`${day(due)}, then ${day(addMonths(due, 1))}`)).toBeVisible()
    await button(page, 'Edit').click()
    await expect(page.getByRole('textbox', { name: 'Next due' })).toHaveValue(due)
    await page.getByLabel('How much is it?').fill('520')
    await page.getByLabel('How often').selectOption({ label: 'Every week' })
    await button(page, 'Save').click()
    await expect(page.getByText('Saved. Check the next due date.', { exact: true })).toBeVisible()
    await expect(page.getByText(`${day(due)}, then ${day(addDays(due, 7))}`)).toBeVisible()
    await expect(page.getByText(`$20 short, due ${day(due)}`)).toBeVisible()
    expect(await w.find('Rent')).toMatchObject({ target: usd(520), repeat: 'weekly', dueDate: due, name: 'Rent' })
  })

  test('keeps a change made elsewhere to something this form left alone', async ({ page, backend, person }) => {
    const w = await withRent({ backend, person })
    await signIn(page)
    await openJob(page, 'Rent')
    await button(page, 'Edit').click()
    await page.getByLabel('Name', { exact: true }).fill('Flat')
    await backend.db.as(person, (sql) => sql('update jobs set target = 60000 where id = $1', [w.jobs.Rent]))
    await button(page, 'Save').click()
    await expect(heading(page, 'Flat')).toBeVisible()
    expect(await w.find('Rent')).toMatchObject({ name: 'Flat', target: usd(600) })
  })

  test('keeps the next due date on screen when its repeat changes after a late payment', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await w.job('Gym', 'bill', { target: usd(50), dueDate: addDays(today, -4), repeat: 'biweekly' }, usd(100))
    await w.spend('Gym', usd(50))
    const next = addDays(today, 10)
    await signIn(page)
    await openJob(page, 'Gym')
    await expect(page.getByText(`${day(next)}, then ${day(addDays(next, 14))}`)).toBeVisible()
    await button(page, 'Edit').click()
    await page.getByLabel('How often').selectOption({ label: 'Every month' })
    await button(page, 'Save').click()
    await expect(page.getByText(`${day(next)}, then ${day(addMonths(next, 1))}`)).toBeVisible()
  })

  test('is not rescheduled from a due date that was paid elsewhere, until that is on screen', async ({ page, backend, person }) => {
    const w = await withRent({ backend, person })
    await signIn(page)
    await openJob(page, 'Rent')
    await button(page, 'Edit').click()
    await page.getByLabel('Name', { exact: true }).fill('Flat')
    await page.getByLabel('How often').selectOption({ label: 'Every week' })
    await markBillPaid(w.db, w.jobs.Rent!, due)
    await button(page, 'Save').click()
    await expect(page.getByRole('alert')).toContainText('The figures have changed')
    // What they typed is kept, and the date they left alone is now the true one.
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Flat')
    await expect(page.getByLabel('How often')).toHaveValue('weekly')
    const next = addMonths(due, 1)
    await expect(page.getByRole('textbox', { name: 'Next due' })).toHaveValue(next)
    expect(await w.find('Rent')).toMatchObject({ name: 'Rent', repeat: 'monthly' })
    await button(page, 'Save').click()
    await expect(page.getByText(`${day(next)}, then ${day(addDays(next, 7))}`)).toBeVisible()
    expect(await w.find('Rent')).toMatchObject({ name: 'Flat', repeat: 'weekly' })
  })

  test('is marked paid, and then not paid', async ({ page, backend, person }) => {
    const w = await withRent({ backend, person })
    await signIn(page)
    await openJob(page, 'Rent')
    await button(page, `Mark ${day(due)} as paid`).click()
    await expect(page.getByText(`${day(addMonths(due, 1))}, then ${day(addMonths(due, 2))}`)).toBeVisible()
    expect((await w.find('Rent')).paidThrough).toBe(due)
    // Only the dates changed.
    expect(await w.holds('Rent')).toBe(usd(500))
    await button(page, `Mark ${day(due)} as not paid`).click()
    await expect(button(page, `Mark ${day(due)} as paid`)).toBeVisible()
    const l = await w.load()
    expect(billStatus(await w.find('Rent'), l).nextDue).toBe(due)
  })

  test('has its dates and facts beside it on a desktop, and between its form and its moves on a phone', async ({ page, backend, person }) => {
    await withRent({ backend, person })
    await signIn(page)
    await openJob(page, 'Rent')
    // A bill's status says what it needs, so no sentence repeats it.
    await expect(page.locator('.card:has(.figure) p:not(.figure)')).toHaveCount(0)
    await button(page, 'Edit').click()
    const top = async (selector: string) => (await page.locator(selector).boundingBox())!
    const order = ['.card:has(.figure)', '.panel', '.bill-dates', '.facts', '.card:has(.rows)']
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 })
      // The page is told of the new width just after its css is.
      await expect(page.locator('.column')).toHaveCount(width === 390 ? 1 : 2)
      const [job, form, dates, facts, moves] = await Promise.all(order.map(top))
      expect(form!.y).toBeGreaterThan(job!.y)
      expect(facts!.y).toBeGreaterThan(dates!.y)
      expect(moves!.y).toBeGreaterThan(form!.y)
      if (width === 390) {
        expect(dates!.y).toBeGreaterThan(form!.y)
        expect(moves!.y).toBeGreaterThan(facts!.y)
      } else {
        expect(dates!.x).toBeGreaterThan(job!.x + job!.width)
        expect(dates!.y).toBeCloseTo(job!.y, 0)
      }
    }
  })

  test('that is late says so on Home and in Jobs', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await w.job('Water', 'bill', { target: usd(40), dueDate: addDays(today, -3), repeat: 'monthly' })
    await signIn(page)
    await expect(page.getByRole('link', { name: /^Water \$0\.00 Overdue since .*, \$40 short$/ })).toBeVisible()
    expect(await faults(page)).toEqual([])
    await openJob(page, 'Water')
    await expect(page.getByText(/^Overdue since .*, \$40 short/)).toBeVisible()
  })
})

test.describe('archiving', () => {
  test('gives the money back first, and it can be brought back', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await signIn(page)
    await openJob(page, 'Dining')
    await button(page, 'Archive').click()
    await expect(page.getByText('The $100 in it goes back to "No job yet"')).toBeVisible()
    await button(page, 'Free $100 and archive').click()
    await expect(page.getByText('This job is archived')).toBeVisible()
    for (const name of ['Edit', 'Archive', 'Put money in']) await expect(button(page, name)).toHaveCount(0)
    expect([(await w.find('Dining')).archived, await w.holds('Dining'), await w.free()]).toEqual([true, 0, usd(700)])
    await page.getByRole('link', { name: 'Jobs' }).first().click()
    await expect(page.getByRole('heading', { name: 'Archived' })).toBeVisible()
    await page.getByRole('main').getByRole('link', { name: 'Dining' }).click()
    await button(page, 'Bring it back').click()
    await expect(button(page, 'Put money in')).toBeVisible()
    expect((await w.find('Dining')).archived).toBe(false)
  })

  test('is not offered while a job is overspent', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await w.spend('Dining', usd(138))
    await signIn(page)
    await openJob(page, 'Dining')
    await button(page, 'Archive').click()
    await expect(page.getByText('Cover that first')).toBeVisible()
    await expect(button(page, /archive/i)).toHaveCount(1)
    await button(page, 'Close').click()
    await expect(button(page, 'Archive')).toBeFocused()
  })

  test('is offered for a goal that was reached and spent', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await w.job('Trip', 'goal', { target: usd(400), dueDate: addDays(today, 90) }, usd(400))
    await w.spend('Trip', usd(400))
    await signIn(page)
    await openJob(page, 'Trip')
    await expect(page.getByText('You reached this goal and used it')).toBeVisible()
    await button(page, 'Archive').click()
    await button(page, 'Archive it').click()
    await expect(page.getByText('This job is archived')).toBeVisible()
    expect((await w.find('Trip')).archived).toBe(true)
  })

  test('a goal with no date says how far it is from its target, until it was reached and spent', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await w.job('Trip', 'goal', { target: usd(400) }, usd(100))
    await signIn(page)
    await openJob(page, 'Trip')
    await expect(page.getByText('Trip is $300 from its target.')).toBeVisible()
    await w.assign(null, 'Trip', usd(300))
    await w.spend('Trip', usd(400))
    await page.reload()
    await expect(page.getByText('You reached this goal and used it')).toBeVisible()
    await expect(page.getByText('from its target')).toHaveCount(0)
  })
})

test.describe('a debt', () => {
  async function twoDebts(where: Where) {
    const w = await everyday(where)
    await updateGroceries(w)
    for (const name of ['Amex', 'Visa']) await w.account(name, 'card', usd(-800), usd(800))
    await w.job('Amex debt', 'debt', { accountId: w.accounts.Amex! })
    return w
  }
  /** Filled, so that only debts are left to suggest. */
  const updateGroceries = (w: World) => w.assign(null, 'Groceries', usd(180))

  test("has its interest rate asked for, and the highest goes first", async ({ page, backend, person }) => {
    const w = await twoDebts({ backend, person })
    await updateAccount(w.db, w.accounts.Amex!, { apr: 12 })
    await signIn(page)
    await page.getByRole('navigation').getByRole('link', { name: 'Jobs' }).click()
    await button(page, 'Add a job').click()
    await page.getByLabel('What is it for?').selectOption({ label: 'Paying off a debt' })
    // Amex already has one.
    await expect(page.getByLabel('Which debt?').getByRole('option')).toHaveText(['Visa'])
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Visa debt')
    await page.getByLabel('Interest rate').fill('lots')
    await button(page, 'Add job').click()
    await expect(page.getByLabel('Interest rate')).toBeFocused()
    await page.getByLabel('Interest rate').fill('24.99')
    await button(page, 'Add job').click()
    await expect(page.getByRole('main').getByRole('link', { name: /^Visa debt/ })).toBeVisible()
    expect((await w.load()).accounts.find((a) => a.name === 'Visa')!.apr).toBe(24.99)

    const suggested = async () => {
      await page.getByRole('main').getByRole('link', { name: 'Give it a job' }).click()
      const debts = page.getByRole('button', { name: /^Give .* debt\./ })
      await expect(debts.first()).toBeVisible()
      return debts.first().getAttribute('aria-label')
    }
    expect(await suggested()).toContain('Visa debt')

    await openJob(page, 'Amex debt')
    await button(page, 'Edit').click()
    await expect(page.getByLabel('Interest rate')).toHaveValue('12')
    await page.getByLabel('Interest rate').fill('29.9')
    await button(page, 'Save').click()
    await expect(page.getByText('29.9%', { exact: true })).toBeVisible()
    await page.getByRole('link', { name: 'Jobs' }).first().click()
    expect(await suggested()).toContain('Amex debt')
  })
})

test.describe('Home', () => {
  test('shows the day of the next check-in, or a way to start one that is open', async ({ page, backend, person }) => {
    await everyday({ backend, person })
    await signIn(page)
    await expect(page.getByText('Next check-in')).toBeVisible()
    await expect(page.getByText(/^Sunday, /)).toBeVisible()
    // As if setup was finished two weeks ago.
    const past = addDays(today, -14)
    await backend.db.owner('alter table checkins disable trigger user')
    await backend.db.owner(
      'update checkins set due_date = $1, finished_on = $1, finished_at = $2 where user_id = $3', [past, `${past}T12:00:00Z`, person.sub],
    )
    await backend.db.owner('alter table checkins enable trigger user')
    await comeBack(page)
    await page.getByRole('link', { name: /^Your check-in is ready/ }).click()
    await expect(heading(page, 'Catch up with your bank')).toBeFocused()
  })

  test("shows this week's promise and how it is going", async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await backend.db.as(person, (sql) =>
      sql("insert into promises (kind, job_id, amount, text, made_on) values ('limit', $1, 8000, '', $2)", [w.jobs.Dining, today]),
    )
    await w.spend('Dining', usd(50))
    await signIn(page)
    const card = page.getByRole('region', { name: "This week's promise" })
    await expect(card).toContainText('Dining under $80')
    await expect(card).toContainText('$50 spent')
    await expect(card.locator('.parts .done')).toHaveCount(3)
  })

  test('puts a notice under the plain Home row on a phone, and above everything on a desktop', async ({ page, backend, person, network }) => {
    await everyday({ backend, person })
    await signIn(page)
    await expect(heading(page, '$600 has no job yet')).toBeVisible()
    await network.setOffline(true)
    await expect(notices(page)).toContainText("You're offline.")
    const notice = (await notices(page).boundingBox())!
    expect(notice.y + notice.height).toBeLessThanOrEqual((await page.locator('main .card').first().boundingBox())!.y)
    const row = page.getByRole('main').getByText('Home', { exact: true })
    if (isWide(page)) return expect(row).toHaveCount(0)
    const home = (await row.boundingBox())!
    expect(notice.y).toBeGreaterThanOrEqual(home.y + home.height)
  })

  test('keeps focus on its heading when the money changes under it', async ({ page, backend, person, network }) => {
    const w = await everyday({ backend, person })
    await signIn(page)
    await page.getByRole('navigation').getByRole('link', { name: 'Jobs' }).click()
    await page.getByRole('navigation').getByRole('link', { name: 'Home' }).click()
    await expect(heading(page, '$600 has no job yet')).toBeFocused()
    /** Then loads everything again, as coming back online does. */
    const again = async () => (await network.setOffline(true), await network.setOffline(false))
    await w.assign(null, 'Dining', usd(600))
    await again()
    await expect(heading(page, 'All your money has a job')).toBeFocused()
    await w.spend(null, usd(50))
    await again()
    await expect(heading(page, "You've assigned $50 more than you have")).toBeFocused()
    await w.assign('Dining', null, usd(60))
    await again()
    await expect(heading(page, '$10 has no job yet')).toBeFocused()
  })

  test('shows what needs attention, and every job where there is room', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await w.job('Rent', 'bill', { target: usd(500), dueDate: addDays(today, 10), repeat: 'monthly' })
    await w.spend('Dining', usd(138))
    await signIn(page)
    const list = page.getByRole('region', { name: isWide(page) ? 'Jobs' : 'Needs attention' })
    await expect(list.locator('.job-line')).toHaveCount(isWide(page) ? 3 : 2)
    await expect(list).toContainText(`$500 short, due ${formatDay(addDays(today, 10), today)}`)
    await expect(list.getByRole('link', { name: 'See all jobs' })).toHaveCount(isWide(page) ? 0 : 1)
    await expect(page.getByRole('link', { name: 'Cover it: Dining' })).toHaveCount(1)
    expect(await faults(page)).toEqual([])
  })

  test('offers no way to cover an archived job, whose line still opens it', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await updateJob(w.db, w.jobs.Dining!, { archived: true }, { today })
    await w.spend('Dining', usd(138))
    await signIn(page)
    const list = page.getByRole('region', { name: isWide(page) ? 'Jobs' : 'Needs attention' })
    const line = list.getByRole('link', { name: /^Dining −\$\d+\.00 / })
    await expect(line).toBeVisible()
    await expect(page.getByRole('link', { name: /^Cover/ })).toHaveCount(0)
    expect(await faults(page)).toEqual([])
    await line.click()
    await expect(heading(page, 'Dining')).toBeFocused()
    await expect(button(page, 'Bring it back')).toBeVisible()
  })

  for (const size of [16, 32] as const) {
    test(`the next bills, one with a long name, fit every width with text of ${size}px`, async ({ page, backend, person }) => {
      test.skip(isWide(page), 'a panel of a phone')
      const w = await everyday({ backend, person })
      await w.account('Rainy day', 'savings', usd(5000))
      const bill = { target: usd(1234.56), dueDate: addDays(today, 10), repeat: 'monthly' } as const
      await w.job('Homeowners insurance for the house and the garage', 'bill', bill, usd(1234.56))
      await w.job('Rent', 'bill', { ...bill, target: usd(500) }, usd(500))
      await setTextSize(page, size)
      await signIn(page)
      const bills = page.getByRole('region', { name: 'Next bills' })
      await expect(bills.getByRole('link', { name: /^Homeowners .* Ready$/ })).toBeVisible()
      expect(await faultsAtEveryWidth(page)).toEqual({})
      // They were there to be looked at in one column.
      await page.setViewportSize({ width: 320, height: 844 })
      await expect(bills.locator('.bills .words')).toHaveCount(2)
    })
  }

  test('shows the next bills on a phone when nothing needs attention', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await w.job('Rent', 'bill', { target: usd(500), dueDate: addDays(today, 10), repeat: 'monthly' }, usd(500))
    await signIn(page)
    await expect(page.getByText('Net worth')).toBeVisible()
    await expect(page.getByRole('region', { name: 'Needs attention' })).toHaveCount(0)
    if (isWide(page)) return expect(page.getByRole('region', { name: 'Next bills' })).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Next bills' }).getByRole('link', { name: /^Rent .* Ready$/ })).toBeVisible()
  })

  test('lists the latest purchases on a wide screen only, and not before there are any', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await signIn(page)
    await expect(page.getByText('Net worth')).toBeVisible()
    const latest = page.getByRole('region', { name: 'Latest purchases' })
    await expect(latest).toHaveCount(0)
    await w.spend('Dining', usd(12.5))
    await comeBack(page)
    await expect(page.getByText('$987.50', { exact: true })).toBeVisible()
    if (!isWide(page)) return expect(latest).toHaveCount(0)
    await expect(latest.getByRole('listitem')).toHaveCount(1)
    await expect(latest.getByRole('link', { name: /^Shop .*, Dining paid \$12\.50$/ })).toBeVisible()
    await latest.getByRole('link', { name: 'See all purchases' }).click()
    await expect(heading(page, 'Activity')).toBeFocused()
  })

  test('with all the money placed says so, with nothing to press', async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await w.assign(null, 'Groceries', usd(600))
    await signIn(page)
    await expect(heading(page, 'All your money has a job')).toBeVisible()
    await expect(page.getByRole('main').getByRole('link', { name: 'Give it a job' })).toHaveCount(0)
  })
})

test('a change is refused politely while offline, and a job opened by its address works', async ({ page, backend, person, network }) => {
  const w = await everyday({ backend, person })
  await signIn(page)
  await expect(heading(page, '$600 has no job yet')).toBeVisible()
  await page.goto(`/jobs/${w.jobs.Dining}`)
  await expect(heading(page, 'Dining')).toBeVisible()
  await network.setOffline(true)
  for (const name of ['Put money in', 'Edit', 'Archive']) await expect(button(page, name)).toBeDisabled()
  await network.setOffline(false)
  await expect(button(page, 'Edit')).toBeEnabled()
  await page.goto('/jobs/00000000-0000-4000-8000-000000000000')
  await expect(heading(page, "That job isn't here")).toBeVisible()
})

for (const count of [0, 1, 40]) {
  test(`${count} jobs with long names and large amounts fit`, async ({ page, backend, person }) => {
    const w = new World({ backend, person })
    await w.account('Everyday', 'checking', 99_999_999_999)
    const kinds = ['bill', 'spending', 'goal'] as const
    for (let i = 0; i < count; i++) {
      const kind = kinds[i % 3]!
      const name = i % 2 ? `Job ${i}` : `${i} Supercalifragilisticexpialidocious and a great many more words`
      const over = { target: 1_234_567_89, dueDate: kind === 'spending' ? null : addDays(today, i - 3), repeat: kind === 'bill' ? ('monthly' as const) : null }
      await w.job(name, kind, over, i % 4 === 0 ? 123_456_789 : i % 4 === 1 ? 7 : 0)
    }
    if (count > 0) await w.spend(Object.keys(w.jobs)[0]!, 1_333_333_333)
    await w.ready()
    await signIn(page)
    await expect(page.getByText('Net worth')).toBeVisible()
    if (count === 40) {
      const more = page.getByRole('link', { name: /^and \d+ more in Jobs$/ })
      await expect(more).toBeVisible()
      expect((await page.locator('.undrawn').boundingBox())!.height).toBeLessThan(180)
      // The list read out has every job that holds money.
      await expect(page.getByRole('list', { name: 'Where your money is' }).getByRole('listitem')).toHaveCount(20)
    }
    const check = async (where: string) => expect(await faults(page), where).toEqual([])
    await check('Home')
    await page.getByRole('navigation').getByRole('link', { name: 'Jobs' }).click()
    await expect(page.getByRole('main').locator('.job-line')).toHaveCount(count)
    await check('Jobs')
    if (count === 0) return
    await page.getByRole('main').locator('.job-line a').first().click()
    await button(page, 'Edit').click()
    await check('a job')
  })
}

test('Jobs with no jobs asks for one first, and the new job opens above everything else', async ({ page, backend, person }) => {
  const w = new World({ backend, person })
  await w.account('Everyday', 'checking', usd(500))
  await w.ready()
  await signIn(page)
  await page.getByRole('navigation').getByRole('link', { name: 'Jobs' }).click()
  await expect(button(page, 'Add a job')).toHaveClass('button')
  const give = page.getByRole('main').getByRole('link', { name: 'Give it a job' })
  await expect(give).toHaveClass('button outline')
  await button(page, 'Add a job').click()
  const form = (await page.locator('.panel').boundingBox())!
  expect(form.y + form.height).toBeLessThanOrEqual((await give.boundingBox())!.y)
})

test('Jobs lines up its rows at every width, and says what an archived job still holds', async ({ page, backend, person }) => {
  const w = await everyday({ backend, person })
  await w.job('Old trip', 'goal', {}, usd(45))
  await backend.db.as(person, (sql) => sql('update jobs set archived = true where id = $1', [w.jobs['Old trip']!]))
  await page.setViewportSize({ width: 1280, height: 844 })
  await signIn(page)
  await page.getByRole('navigation').getByRole('link', { name: 'Jobs' }).click()
  const main = page.getByRole('main')
  await expect(main.getByRole('link', { name: 'Old trip $45.00 still in it', exact: true })).toBeVisible()
  await expect(main.getByRole('heading', { level: 2 })).toHaveText(['Spending', 'Archived'])
  const row = (name: string) => page.locator('.job-line', { hasText: name })
  const at = (name: string, part: string) => row(name).locator(part).evaluate((e) => e.getBoundingClientRect().toJSON() as DOMRect)
  const free = () => page.locator('.free-money').evaluate((e) => e.getBoundingClientRect().toJSON() as DOMRect)
  const panel = () => page.locator('.columns .card:not(.free-money)').evaluate((e) => e.getBoundingClientRect().toJSON() as DOMRect)
  // Dining has no target, so it has no bar.
  await expect(row('Dining').locator('.meter')).toHaveCount(0)
  expect((await at('Dining', '.words')).left).toBeCloseTo((await at('Groceries', '.words')).left, 0)
  expect((await at('Dining', '.amount')).right).toBeCloseTo((await at('Groceries', '.amount')).right, 0)
  expect((await at('Groceries', '.words')).top).toBeLessThan((await at('Groceries', '.amount')).bottom)
  expect((await free()).left).toBeGreaterThan((await panel()).right)
  await page.setViewportSize({ width: 390, height: 844 })
  // Now a line on the page, once the screen has been drawn again.
  await expect(page.locator('.free-money')).not.toHaveClass(/card/)
  expect((await free()).bottom).toBeLessThanOrEqual((await panel()).top)
  for (const name of ['Dining', 'Groceries']) {
    expect((await at(name, '.words')).top, name).toBeGreaterThanOrEqual((await at(name, '.amount')).bottom)
    expect((await at(name, '.words')).left, name).toBeCloseTo((await at(name, '.job-name')).left, 0)
  }
  expect(await faults(page)).toEqual([])
})
