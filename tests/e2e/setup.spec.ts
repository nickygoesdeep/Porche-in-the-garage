import type { Page } from '@playwright/test'
import { addDays, dayOfWeek, todayIn } from '../../core/src/dates.js'
import { summary } from '../../core/src/ledger.js'
import { loadLedger } from '../../data/loadLedger.js'
import { loadCheckins, loadProfile } from '../../data/profile.js'
import { faults, faultsAtEveryWidth, filled, panelWidths, setTextSize } from './faults.js'
import { addAccount, expect, finishSetup, giveAll, heading, signIn, test } from './fixtures.js'

const next = 'Continue'

test('from nothing to all your money has a job', async ({ page, backend, person }) => {
  await signIn(page)
  await expect(heading(page, 'Add your accounts')).toBeVisible()
  await addAccount(page, 'Checking', 'Everyday', '3000')
  await addAccount(page, 'Credit card', 'Visa', '2,000.00', 'paying it all now')
  await expect(page.getByText('You owe $2,000')).toBeVisible()
  await page.getByRole('button', { name: next }).click()

  await expect(heading(page, 'Pick some jobs')).toBeFocused()
  await page.getByRole('checkbox', { name: 'Rent or mortgage' }).check()
  await page.getByLabel('How much is it?').fill('800')
  await page.getByLabel('Next due').fill(addDays(todayIn('America/Chicago', new Date()), 5))
  await page.getByRole('checkbox', { name: 'Groceries' }).check()
  await page.getByRole('button', { name: next }).click()

  await expect(heading(page, 'Give your money jobs')).toBeVisible()
  await expect(page.getByText('$1,000 has no job yet')).toBeVisible()
  // Nothing was assigned without asking.
  expect((await loadLedger(backend.db.client(person))).assignments).toEqual([])

  await page.getByRole('button', { name: /^Give \$800 to Rent or mortgage/ }).click()
  await expect(page.getByText('$200 has no job yet')).toBeVisible()
  await giveAll(page, 'Groceries')
  await expect(page.getByText('All your money has a job')).toBeVisible()
  await page.getByRole('button', { name: next }).click()

  await expect(heading(page, 'Pick your check-in day')).toBeVisible()
  await expect(page.getByRole('radio', { name: 'Sunday' })).toBeChecked()
  await page.getByRole('button', { name: 'Finish setup' }).click()
  await expect(heading(page, 'All your money has a job')).toBeVisible()

  const db = backend.db.client(person)
  const today = todayIn('America/Chicago', new Date())
  expect(summary(await loadLedger(db)).noJobYet).toBe(0)
  expect(await loadProfile(db)).toEqual({ timezone: 'America/Chicago', checkinDay: 0, calendarId: expect.any(String) })
  expect(await loadCheckins(db)).toMatchObject([{ dueDate: today, finishedOn: today }])

  await page.reload()
  await expect(heading(page, 'All your money has a job')).toBeVisible()
})

test('the first check-in shown is at least four days away', async ({ page }) => {
  await signIn(page)
  await addAccount(page, 'Checking', 'Everyday', '10')
  await page.getByRole('button', { name: next }).click()
  await page.getByRole('button', { name: next }).click()
  await page.getByRole('button', { name: 'Leave $10 for later' }).click()
  const today = todayIn('America/Chicago', new Date())
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
  await page.getByRole('radio', { name: DAYS[dayOfWeek(addDays(today, 2))]! }).check()
  const first = new Date(`${addDays(today, 9)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
  await expect(page.getByText(new RegExp(`${first}\\b`))).toBeVisible()
})

test('a card paid over time leaves its balance out of free money', async ({ page, backend, person }) => {
  await signIn(page)
  await addAccount(page, 'Checking', 'Everyday', '3000')
  await page.getByLabel('What kind of account is it?').selectOption({ label: 'Credit card' })
  await page.getByLabel('Name', { exact: true }).fill('Visa')
  await page.getByLabel(/^How much/).fill('2000')
  await page.getByRole('button', { name: 'Add account' }).click()
  await expect(page.getByText('Choose how you are paying it off.')).toBeVisible()
  await page.getByRole('radio', { name: 'some of each' }).check()
  await page.getByLabel('How much are you paying now?').fill('500')
  await page.getByRole('button', { name: 'Add account' }).click()
  await expect(page.getByText('$1,500.00 of it over time')).toBeVisible()
  await page.getByRole('button', { name: next }).click()

  await page.getByRole('checkbox', { name: 'Visa debt' }).check()
  await page.getByRole('button', { name: next }).click()
  await expect(page.getByText('$2,500 has no job yet')).toBeVisible()
  const { accounts, jobs } = await loadLedger(backend.db.client(person))
  const visa = accounts.find((a) => a.name === 'Visa')!
  expect(visa).toMatchObject({ startBalance: -200_000, startCarriedDebt: 150_000 })
  expect(jobs).toMatchObject([{ kind: 'debt', accountId: visa.id }])
})

test('an amount that cannot be read is refused, never guessed', async ({ page }) => {
  await signIn(page)
  await page.getByLabel('Name', { exact: true }).fill('Everyday')
  for (const typed of ['', '12,34', 'about 50', '1.005', '-20', '9999999999999']) {
    await page.getByLabel(/^How much/).fill(typed)
    await page.getByRole('button', { name: 'Add account' }).click()
    await expect(page.getByLabel(/^How much/)).toHaveAttribute('aria-invalid', 'true')
    await expect(page.getByLabel(/^How much/)).toBeFocused()
  }
  await expect(page.getByRole('heading', { name: 'Everyday' })).toHaveCount(0)
})

test('leaving setup midway and coming back keeps what was saved', async ({ page, backend, person }) => {
  await signIn(page)
  await addAccount(page, 'Checking', 'Everyday', '3000')
  await page.reload()
  await expect(heading(page, 'Add your accounts')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Everyday' })).toBeVisible()
  await page.getByRole('button', { name: next }).click()
  await page.getByRole('checkbox', { name: 'Groceries' }).check()
  await page.getByRole('button', { name: next }).click()
  await expect(heading(page, 'Give your money jobs')).toBeVisible()
  await page.reload()
  await expect(heading(page, 'Give your money jobs')).toBeVisible()
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page.getByRole('heading', { name: 'Groceries' })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'Groceries' })).toHaveCount(0)
  await page.getByRole('button', { name: next }).click()
  await expect(page.getByText('$3,000 has no job yet')).toBeVisible()
  const saved = await loadLedger(backend.db.client(person))
  expect([saved.accounts.length, saved.jobs.length]).toEqual([1, 1])
})

test('a mistyped starting balance can be put right during setup', async ({ page, backend, person }) => {
  await signIn(page)
  await addAccount(page, 'Checking', 'Everyday', '300')
  await page.getByRole('button', { name: 'Change Everyday' }).click()
  const card = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Everyday' }) })
  await card.getByLabel(/^How much/).fill('3000')
  await card.getByRole('button', { name: 'Save' }).click()
  await expect(card.getByText('$3,000.00', { exact: true })).toBeVisible()
  const { accounts, txns } = await loadLedger(backend.db.client(person))
  expect(accounts).toMatchObject([{ startBalance: 300_000 }])
  expect(txns).toEqual([])
  await page.getByRole('button', { name: 'Remove Everyday' }).click()
  await expect(page.getByRole('heading', { name: 'Everyday' })).toHaveCount(0)
})

/** The page's last button is under its last panel, and every panel has one width. */
async function oneColumn(page: Page, width: number, way: string) {
  expect(await panelWidths(page)).toEqual([width])
  const last = (await page.locator('main .card').last().boundingBox())!
  const on = (await page.locator('.end').getByRole('button', { name: way }).boundingBox())!
  expect(on.y).toBeGreaterThanOrEqual(last.y + last.height)
  expect(await faults(page)).toEqual([])
}

test('setup is one column of panels, and each step ends with the way on', async ({ page }, info) => {
  const width = info.project.name === 'desktop' ? 720 : 362
  await signIn(page)
  await expect(heading(page, 'Add your accounts')).toBeVisible()
  // The new account's own panel, and no empty one for the accounts there aren't.
  await expect(page.locator('main .card')).toHaveCount(1)
  expect(await filled(page)).toEqual(['Add account'])
  await addAccount(page, 'Checking', 'Everyday', '3000')
  await addAccount(page, 'Savings', 'Rainy day', '200')
  await expect(page.locator('main .card')).toHaveCount(2)
  await oneColumn(page, width, next)
  expect(await filled(page)).toEqual([next])
  await page.getByRole('button', { name: next }).click()

  await expect(heading(page, 'Pick some jobs')).toBeFocused()
  const bills = page.getByRole('region', { name: 'Bills', exact: true })
  const rent = bills.getByRole('checkbox', { name: 'Rent or mortgage' })
  await rent.check()
  // Its fields open under it, before the next job.
  const amount = (await bills.getByLabel('How much is it?').boundingBox())!
  expect(amount.y).toBeGreaterThan((await rent.boundingBox())!.y)
  expect(amount.y).toBeLessThan((await bills.getByRole('checkbox', { name: 'Phone' }).boundingBox())!.y)
  await expect(page.getByRole('region', { name: 'Goals and debt' }).getByRole('checkbox')).toHaveCount(2)
  await oneColumn(page, width, next)
  expect(await filled(page)).toEqual([next])
  await page.getByRole('button', { name: 'Add your own' }).click()
  expect(await filled(page)).toEqual(['Add job'])
  await page.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: next }).click()

  await expect(heading(page, 'Give your money jobs')).toBeFocused()
  await oneColumn(page, width, 'Leave $3,200 for later')
  await page.getByRole('button', { name: 'Leave $3,200 for later' }).click()
  await expect(heading(page, 'Pick your check-in day')).toBeFocused()
  await oneColumn(page, width, 'Finish setup')
  expect(await filled(page)).toEqual(['Finish setup'])
})

/** Every step, with everything open that can be. */
for (const text of [16, 32] as const) {
  test(`every step of setup fits every width with text of ${text}px`, async ({ page }) => {
    test.setTimeout(60_000)
    await setTextSize(page, text)
    await signIn(page)
    const fits = async (step: string) => expect(await faultsAtEveryWidth(page), step).toEqual({})
    await expect(heading(page, 'Add your accounts')).toBeVisible()
    await fits('no accounts')
    await addAccount(page, 'Checking', 'Everyday', '1,234,567.89')
    await page.getByLabel('What kind of account is it?').selectOption({ label: 'Credit card' })
    await page.getByLabel('Name', { exact: true }).fill('Travel card')
    await page.getByLabel(/^How much/).fill('2,205.10')
    await page.getByRole('radio', { name: 'some of each' }).check()
    await page.getByLabel('How much are you paying now?').fill('705.10')
    await page.getByRole('button', { name: 'Add account' }).click()
    await page.getByRole('button', { name: 'Change Travel card' }).click()
    await fits('accounts')
    await page.getByRole('region', { name: 'New account' }).getByLabel('Name', { exact: true }).fill('Boat')
    await page.getByRole('button', { name: next, exact: true }).click()
    await expect(page.getByRole('alert')).toContainText("There's an account still in the form")
    await fits('an account not saved')
    await page.getByRole('button', { name: 'Continue without it' }).click()
    await page.getByRole('button', { name: 'Add your own' }).click()
    await page.getByLabel('Name', { exact: true }).fill('Trip to Lisbon')
    await page.getByRole('button', { name: 'Add job' }).click()
    for (const name of ['Rent or mortgage', 'Groceries', 'Emergency fund', 'Travel card debt']) await page.getByRole('checkbox', { name }).check()
    await fits('jobs')
    await page.getByRole('button', { name: 'Add your own' }).click()
    await fits('a job of their own')
    await page.getByLabel('Name', { exact: true }).fill('Trip to Porto')
    await page.getByRole('button', { name: next, exact: true }).click()
    await expect(page.getByRole('alert')).toContainText("There's a job still in the form")
    await fits('a job not added')
    await page.getByRole('button', { name: 'Continue without it' }).click()
    await expect(heading(page, 'Give your money jobs')).toBeFocused()
    await fits('giving')
    await page.getByRole('button', { name: /^Leave/ }).click()
    await expect(heading(page, 'Pick your check-in day')).toBeFocused()
    await fits('the day')
  })
}
