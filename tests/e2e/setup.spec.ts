import { addDays, dayOfWeek, todayIn } from '../../core/src/dates.js'
import { summary } from '../../core/src/ledger.js'
import { loadLedger } from '../../data/loadLedger.js'
import { loadCheckins, loadProfile } from '../../data/profile.js'
import { addAccount, expect, finishSetup, giveAll, heading, signIn, test } from './fixtures.js'

const next = 'Continue'

test('from nothing to every dollar has a job', async ({ page, backend, person }) => {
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

  await expect(heading(page, 'Give every dollar a job')).toBeVisible()
  await expect(page.getByText('$1,000 has no job yet')).toBeVisible()
  // Nothing was assigned without asking.
  expect((await loadLedger(backend.db.client(person))).assignments).toEqual([])

  await page.getByRole('button', { name: /^Give \$800 to Rent or mortgage/ }).click()
  await expect(page.getByText('$200 has no job yet')).toBeVisible()
  await giveAll(page, 'Groceries')
  await expect(page.getByText('Every dollar has a job')).toBeVisible()
  await page.getByRole('button', { name: next }).click()

  await expect(heading(page, 'Pick your check-in day')).toBeVisible()
  await expect(page.getByRole('radio', { name: 'Sunday' })).toBeChecked()
  await page.getByRole('button', { name: 'Finish setup' }).click()
  await expect(heading(page, 'Every dollar has a job')).toBeVisible()

  const db = backend.db.client(person)
  const today = todayIn('America/Chicago', new Date())
  expect(summary(await loadLedger(db)).noJobYet).toBe(0)
  expect(await loadProfile(db)).toEqual({ timezone: 'America/Chicago', checkinDay: 0 })
  expect(await loadCheckins(db)).toMatchObject([{ dueDate: today, finishedOn: today }])

  await page.reload()
  await expect(heading(page, 'Every dollar has a job')).toBeVisible()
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
  await expect(page.getByText('$1,500 of it over time')).toBeVisible()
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

for (const how of ['refused', 'lost'] as const) {
  test(`a save whose request is ${how} keeps the input and retries without doubling`, async ({ page, backend, person, network }) => {
    await signIn(page)
    network.fail('POST', '/accounts', how)
    await page.getByLabel('Name', { exact: true }).fill('Everyday')
    await page.getByLabel(/^How much/).fill('3000')
    await page.getByRole('button', { name: 'Add account' }).click()
    await expect(page.getByRole('alert')).toContainText("couldn't be saved")
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Everyday')
    await expect(page.getByLabel(/^How much/)).toHaveValue('3000')

    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByRole('heading', { name: 'Everyday' })).toBeVisible()
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue('')
    await page.getByRole('button', { name: next }).click()

    network.fail('POST', '/jobs', how)
    await page.getByRole('checkbox', { name: 'Groceries' }).check()
    await page.getByRole('checkbox', { name: 'Dining' }).check()
    await page.getByRole('button', { name: next }).click()
    await expect(page.getByRole('alert')).toContainText("couldn't be saved")
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(heading(page, 'Give every dollar a job')).toBeVisible()

    network.fail('POST', '/rpc/assign_money', how)
    await giveAll(page, 'Dining')
    await expect(page.getByRole('alert')).toContainText("couldn't be saved")
    await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('3,000')
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByText('Every dollar has a job')).toBeVisible()

    const saved = await loadLedger(backend.db.client(person))
    expect(saved.accounts).toHaveLength(1)
    expect(saved.jobs).toHaveLength(2)
    expect(saved.assignments).toHaveLength(1)
  })
}

test('placing everything again after losing the connection part way never gives a job its money twice', async ({ page, backend, person, network }) => {
  await signIn(page)
  await addAccount(page, 'Checking', 'Everyday', '3000')
  await page.getByRole('button', { name: next }).click()
  for (const [name, amount] of [['Groceries', '480'], ['Dining', '150'], ['Gas and transport', '120']] as const) {
    const box = page.getByRole('checkbox', { name })
    await box.check()
    await page.getByRole('listitem').filter({ has: box }).getByLabel(/^How much/).fill(amount)
  }
  await page.getByRole('button', { name: next }).click()
  const suggestions = page.getByRole('button', { name: /^Give \$/ })
  await expect(suggestions).toHaveCount(3)

  // The first one is saved, though its reply never arrives, so only two are still to do.
  network.fail('POST', '/rpc/assign_money', 'lost')
  await page.getByRole('button', { name: 'Place them all for me' }).click()
  await expect(page.getByRole('alert')).toContainText("couldn't be saved")
  await expect(suggestions).toHaveCount(2)
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('$2,250 has no job yet')).toBeVisible()
  const { assignments } = await loadLedger(backend.db.client(person))
  expect(assignments.map((a) => a.amount).toSorted((a, b) => a - b)).toEqual([12_000, 15_000, 48_000])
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
  await expect(heading(page, 'Give every dollar a job')).toBeVisible()
  await page.reload()
  await expect(heading(page, 'Give every dollar a job')).toBeVisible()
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
  await expect(card.getByText('$3,000', { exact: true })).toBeVisible()
  const { accounts, txns } = await loadLedger(backend.db.client(person))
  expect(accounts).toMatchObject([{ startBalance: 300_000 }])
  expect(txns).toEqual([])
  await page.getByRole('button', { name: 'Remove Everyday' }).click()
  await expect(page.getByRole('heading', { name: 'Everyday' })).toHaveCount(0)
})
