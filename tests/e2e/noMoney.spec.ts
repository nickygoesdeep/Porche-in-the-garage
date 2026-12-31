import { todayIn } from '../../core/src/dates.js'
import { loadLedger } from '../../data/loadLedger.js'
import { addTxns } from '../../data/writes.js'
import { addAccount, expect, heading, signIn, test } from './fixtures.js'

const next = 'Continue'

test('setup finishes with no money, and the map draws once there is some', async ({ page, backend, person }) => {
  await signIn(page)
  await addAccount(page, 'Checking', 'Everyday', '0')
  await page.getByRole('button', { name: next }).click()
  await page.getByRole('button', { name: next }).click()
  await expect(page.getByText('No money to give a job yet')).toBeVisible()
  await expect(page.locator('.standing svg')).toHaveCount(0)
  await page.getByRole('button', { name: next }).click()
  await page.getByRole('button', { name: 'Finish setup' }).click()
  await expect(heading(page, 'No money to give a job yet')).toBeVisible()
  await page.reload()
  await expect(heading(page, 'No money to give a job yet')).toBeVisible()

  const db = backend.db.client(person)
  const accountId = (await loadLedger(db)).accounts[0]!.id
  const date = todayIn('America/Chicago', new Date())
  await addTxns(db, [{ accountId, date, amount: 5_000, description: 'Pay', merchant: 'Pay', confirmed: true, counted: true, debtPortion: 0 }], 'pay')
  await page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')))
  await expect(heading(page, '$50 has no job yet')).toBeVisible()
  await expect(page.locator('.block')).toHaveText('No job yet')
})

for (const paying of ['paying it all now', 'over time']) {
  test(`setup finishes with only a card, ${paying}`, async ({ page }) => {
    await signIn(page)
    await addAccount(page, 'Credit card', 'Visa', '500', paying)
    await page.getByRole('button', { name: next }).click()
    await page.getByRole('button', { name: next }).click()
    await expect(heading(page, 'Give your money jobs')).toBeVisible()
    await page.getByRole('button', { name: /^(Continue|Sort this out later)$/ }).click()
    await page.getByRole('button', { name: 'Finish setup' }).click()
    await expect(page.getByRole('link', { name: 'Accounts' })).toBeVisible()
    await page.getByRole('link', { name: 'Accounts' }).click()
    await expect(page.getByText('You owe $500')).toBeVisible()
  })
}

test('a screen that breaks says so and offers to reload', async ({ page }) => {
  await page.addInitScript(() => Reflect.deleteProperty(window, 'ResizeObserver'))
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('Something went wrong showing this page. Reload to see where things stand.')
  await expect(page.getByRole('button', { name: 'Reload' })).toBeVisible()
  await expect(page.locator('main .card').getByRole('button')).toHaveCount(1)
})

test('continuing with an account still in the form asks first', async ({ page }) => {
  await signIn(page)
  await addAccount(page, 'Checking', 'Everyday', '10')
  await page.getByLabel('Name', { exact: true }).fill('Savings pot')
  await page.getByRole('button', { name: next, exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('still in the form')
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Savings pot')
  await page.getByRole('button', { name: 'Continue without it' }).click()
  await expect(heading(page, 'Pick some jobs')).toBeVisible()
})
