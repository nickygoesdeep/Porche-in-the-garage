import type { Page } from '@playwright/test'
import { faults } from './faults.js'
import { expect, finishSetup, heading, notices, signIn, test } from './fixtures.js'

/** The database client tries a failed read three more times, waiting longer each time, before giving up. */
const TRIES = 4
const GIVES_UP = { timeout: 15_000 }

const savedCopy = (page: Page) =>
  page.evaluate(() => Object.keys(localStorage).filter((key) => !key.startsWith('sb-')))

test('a failed load is an error, never zero or done', async ({ page, network }) => {
  network.fail('GET', '/accounts', 'refused', TRIES)
  await signIn(page)
  await expect(page.getByRole('alert')).toContainText("Your money couldn't be loaded", GIVES_UP)
  await expect(page.getByText('$0')).toHaveCount(0)
  await expect(page.getByText(/job/)).toHaveCount(0)
  await expect(heading(page, 'Add your accounts')).toHaveCount(0)
})

test('a failed load can be tried again', async ({ page, network }) => {
  network.fail('GET', '/jobs', 'refused', TRIES)
  await signIn(page)
  await page.getByRole('button', { name: 'Try again' }).click(GIVES_UP)
  await expect(heading(page, 'Add your accounts')).toBeVisible()
})

test('offline shows the last data with its time, and nothing can be changed', async ({ page, network }) => {
  await finishSetup(page)
  await network.setOffline(true)
  await expect(notices(page)).toContainText(/You're offline.*Last loaded .*\d:\d\d/)
  await expect(heading(page, 'All your money has a job')).toBeVisible()

  await page.getByRole('link', { name: 'Accounts' }).click()
  await expect(page.getByRole('button', { name: 'Add an account' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Change Everyday' })).toBeDisabled()

  await network.setOffline(false)
  await expect(page.getByRole('button', { name: 'Add an account' })).toBeEnabled()
  await expect(page.getByText("You're offline")).toHaveCount(0)
})

test('the action in a notice is on its own line, under the first of its words', async ({ page, network }) => {
  await finishSetup(page)
  // Coming back online loads once more. Coming back to the app would try that twice.
  await network.setOffline(true)
  network.fail('GET', '/accounts', 'refused', TRIES)
  await network.setOffline(false)
  await expect(notices(page)).toContainText("Your money couldn't be loaded again.", GIVES_UP)
  const words = (await notices(page).locator('p').boundingBox())!
  const again = notices(page).getByRole('button', { name: 'Try again' })
  const action = (await again.boundingBox())!
  expect(action.y).toBeGreaterThanOrEqual(words.y + words.height - 1)
  // The button's own border and padding, 13 in all, hang to the left of its words.
  expect(Math.abs(action.x + 13 - words.x)).toBeLessThan(2)
  expect(await faults(page)).toEqual([])
  await again.click()
  await expect(notices(page)).toHaveText('')
})

test('opening the app with no connection shows the saved copy', async ({ page, network }) => {
  await finishSetup(page)
  // The first visit installs the offline copy of the app itself.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => {}))
  await page.reload()
  await expect(heading(page, 'All your money has a job')).toBeVisible()
  await network.setOffline(true)
  await page.reload()
  await expect(heading(page, 'All your money has a job')).toBeVisible()
  await expect(notices(page)).toContainText('Last loaded')
})

test('the app opens without a connection after a single visit', async ({ page, network }) => {
  await page.goto('/')
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => {}))
  await network.setOffline(true)
  await page.reload()
  await expect(heading(page, 'Know what your money is for')).toBeVisible()
  const hasFont = () => document.fonts.load('1rem "Hanken Grotesk"').then((faces) => faces.length > 0, () => false)
  expect(await page.evaluate(hasFont)).toBe(true)
})

test('an expired session with no connection still opens the saved copy', async ({ page, network }) => {
  await finishSetup(page)
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => {}))
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.endsWith('-auth-token'))!
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), expires_at: 1 }))
  })
  await network.setOffline(true)
  await page.reload()
  await expect(heading(page, 'All your money has a job')).toBeVisible()
  await expect(notices(page)).toContainText("You're offline")
  await network.setOffline(false)
  await expect(page.getByText("You're offline")).toHaveCount(0)
  await expect(heading(page, 'All your money has a job')).toBeVisible()
})

test('a form being filled in survives losing the connection', async ({ page, network }) => {
  await signIn(page)
  await page.getByLabel('Name', { exact: true }).fill('Everyday')
  await network.setOffline(true)
  await expect(page.getByRole('button', { name: 'Add account' })).toBeDisabled()
  await network.setOffline(false)
  await expect(page.getByRole('button', { name: 'Add account' })).toBeEnabled()
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Everyday')
})

test('signing out clears the saved copy', async ({ page }) => {
  await finishSetup(page)
  expect(await savedCopy(page)).toHaveLength(1)
  await page.getByRole('link', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible()
  expect(await page.evaluate(() => localStorage.length)).toBe(0)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible()
})

test('signing out works with no connection', async ({ page, network }) => {
  await finishSetup(page)
  await network.setOffline(true)
  await page.getByRole('link', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible()
  expect(await page.evaluate(() => localStorage.length)).toBe(0)
})

test("one person's copy is never shown to the next", async ({ page, backend, network }) => {
  await finishSetup(page)
  // The first session disappears without a sign-out, so their copy is still on the device.
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) if (key.startsWith('sb-')) localStorage.removeItem(key)
  })
  backend.signInAs(await backend.db.person())
  network.fail('GET', '/accounts', 'refused', TRIES)
  await signIn(page)
  await expect(page.getByRole('alert')).toContainText("Your money couldn't be loaded", GIVES_UP)
  await expect(page.getByText('All your money has a job')).toHaveCount(0)
  expect(await savedCopy(page)).toHaveLength(0)
})

test('a sign-in that Google turns down says so', async ({ page, backend }) => {
  backend.signInAs(null)
  await signIn(page)
  await expect(page.getByRole('alert')).toContainText("Google sign-in didn't finish")
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible()
})
