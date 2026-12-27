import type { Page } from '@playwright/test'
import { addDays, todayIn } from '../../core/src/dates.js'
import { accountBalance } from '../../core/src/ledger.js'
import type { Cents } from '../../core/src/types.js'
import { loadLedger } from '../../data/loadLedger.js'
import { addTxns } from '../../data/writes.js'
import type { FakeBackend } from './fakeBackend.js'
import { addAccount, expect, finishSetup, heading, signIn, test } from './fixtures.js'

const TIMEZONE = 'America/Chicago'
/** The database client tries a failed read three more times before giving up. */
const TRIES = 4
const today = () => todayIn(TIMEZONE, new Date())
const cardOf = (page: Page, name: string) =>
  page.getByRole('listitem').filter({ has: page.getByRole('heading', { name, exact: true }) })
const comeBack = (page: Page) => page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')))

type Person = Parameters<FakeBackend['db']['client']>[0]

/** Another phone or an AI app records something on the first account. */
async function recordElsewhere(backend: FakeBackend, person: Person, amount: Cents) {
  const db = backend.db.client(person)
  const accountId = (await loadLedger(db)).accounts[0]!.id
  const row = { accountId, date: today(), amount, description: 'Elsewhere', merchant: 'Elsewhere', confirmed: true, counted: true, debtPortion: 0 }
  await addTxns(db, [row], crypto.randomUUID())
}

async function openAccount(page: Page) {
  await page.getByRole('link', { name: 'Accounts' }).click()
  await page.getByRole('button', { name: 'Change Everyday' }).click()
  return cardOf(page, 'Everyday')
}

async function reachSuggestions(page: Page) {
  await signIn(page)
  await addAccount(page, 'Checking', 'Everyday', '3000')
  await page.getByRole('button', { name: 'Continue' }).click()
  for (const [name, amount] of [['Groceries', '480'], ['Dining', '150'], ['Gas and transport', '120']] as const) {
    const box = page.getByRole('checkbox', { name })
    await box.check()
    await page.getByRole('listitem').filter({ has: box }).getByLabel(/^How much/).fill(amount)
  }
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('button', { name: /^Give \$/ })).toHaveCount(3)
}

const placed = async (backend: FakeBackend, person: Person) =>
  (await loadLedger(backend.db.client(person))).assignments.map((a) => a.amount).toSorted((a, b) => a - b)

test.describe('a lost reply', () => {
  test('to one suggestion is not saved again by another button', async ({ page, backend, person, network }) => {
    await reachSuggestions(page)
    network.fail('POST', '/rpc/assign_money', 'lost')
    await page.getByRole('button', { name: /^Give \$480 to Groceries/ }).click()
    await page.getByRole('button', { name: 'Place them all for me' }).click()
    await expect(page.getByText('$2,250 has no job yet')).toBeVisible()
    expect(await placed(backend, person)).toEqual([12_000, 15_000, 48_000])
  })

  test('locks every save until the figures have loaded again', async ({ page, backend, person, network }) => {
    await reachSuggestions(page)
    network.fail('POST', '/rpc/assign_money', 'lost')
    network.fail('GET', '/accounts', 'refused', TRIES)
    await page.getByRole('button', { name: /^Give \$480 to Groceries/ }).click()
    const all = page.getByRole('button', { name: 'Place them all for me' })
    await expect(all).toBeDisabled()
    await expect(page.getByRole('status')).toContainText("couldn't be loaded again", { timeout: 15_000 })
    await expect(all).toBeDisabled()
    await page.getByRole('status').getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByText('$2,520 has no job yet')).toBeVisible()
    await all.click()
    await expect(page.getByText('$2,250 has no job yet')).toBeVisible()
    expect(await placed(backend, person)).toEqual([12_000, 15_000, 48_000])
  })

  test('to a balance is not saved again by a reopened form', async ({ page, backend, person, network }) => {
    await finishSetup(page)
    const card = await openAccount(page)
    network.fail('POST', '/rpc/add_transactions', 'lost')
    await card.getByLabel('What is the balance now?').fill('3120')
    await card.getByRole('button', { name: 'Save balance' }).click()
    await expect(card.getByRole('alert')).toContainText("couldn't be saved")
    await page.getByRole('button', { name: 'Close Everyday' }).click()
    await page.getByRole('button', { name: 'Change Everyday' }).click()
    await card.getByLabel('What is the balance now?').fill('3120')
    await card.getByRole('button', { name: 'Save balance' }).click()
    await expect(card.getByText("It's already $3,120")).toBeVisible()
    const l = await loadLedger(backend.db.client(person))
    expect(l.txns.map((t) => t.amount)).toEqual([12_000])
  })

  test('to a balance can be tried again in place', async ({ page, backend, person, network }) => {
    await finishSetup(page)
    const card = await openAccount(page)
    network.fail('POST', '/rpc/add_transactions', 'lost')
    await card.getByLabel('What is the balance now?').fill('3120')
    await card.getByRole('button', { name: 'Save balance' }).click()
    await card.getByRole('button', { name: 'Try again' }).click()
    await expect(card.getByLabel('What is the balance now?')).toHaveValue('')
    const l = await loadLedger(backend.db.client(person))
    expect(l.txns.map((t) => t.amount)).toEqual([12_000])
  })

  test('to a new account shows the account before its form can be opened again', async ({ page, backend, person, network }) => {
    await finishSetup(page)
    await page.getByRole('link', { name: 'Accounts' }).click()
    await page.getByRole('button', { name: 'Add an account' }).click()
    network.fail('POST', '/accounts', 'lost')
    await page.getByLabel('What kind of account is it?').selectOption({ label: 'Cash' })
    await page.getByLabel('Name', { exact: true }).fill('Wallet')
    await page.getByLabel(/^How much/).fill('40')
    await page.getByRole('button', { name: 'Add account' }).click()
    await page.getByRole('button', { name: 'Cancel' }).click()
    await page.getByRole('button', { name: 'Add an account' }).click()
    await expect(page.getByRole('heading', { name: 'Wallet' })).toBeVisible({ timeout: 1 })
    expect((await loadLedger(backend.db.client(person))).accounts).toHaveLength(2)
  })

  test('to a job of their own shows the job before its form can be used again', async ({ page, backend, person, network }) => {
    await signIn(page)
    await addAccount(page, 'Checking', 'Everyday', '3000')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'Add your own' }).click()
    network.fail('POST', '/jobs', 'lost')
    await page.getByLabel('Name', { exact: true }).fill('Haircuts')
    await page.getByRole('button', { name: 'Add job' }).click()
    await page.getByRole('button', { name: 'Cancel' }).click()
    await page.getByRole('button', { name: 'Add your own' }).click()
    await page.getByLabel('Name', { exact: true }).fill('Something')
    await expect(page.getByRole('button', { name: 'Add job' })).toBeEnabled()
    await expect(page.getByRole('heading', { name: 'Haircuts' })).toBeVisible({ timeout: 1 })
    expect((await loadLedger(backend.db.client(person))).jobs).toHaveLength(1)
  })
})

test('two buttons pressed at once save only the first', async ({ page, backend, person }) => {
  await reachSuggestions(page)
  await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('button')]
    buttons.find((b) => b.getAttribute('aria-label')?.startsWith('Give $480'))!.click()
    buttons.find((b) => b.textContent === 'Place them all for me')!.click()
  })
  await expect(page.getByText('$2,520 has no job yet')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Place them all for me' })).toBeEnabled()
  expect(await placed(backend, person)).toEqual([48_000])
})

test('coming back to the app loads new figures and keeps what was being typed', async ({ page, backend, person }) => {
  await finishSetup(page)
  const card = await openAccount(page)
  await card.getByLabel('What is the balance now?').fill('2900')
  await recordElsewhere(backend, person, -5_000)
  await comeBack(page)
  await expect(card.getByText('$2,950', { exact: true })).toBeVisible()
  await expect(card.getByLabel('What is the balance now?')).toHaveValue('2900')
})

test('a correction is worked out from fresh figures, not the ones on screen', async ({ page, backend, person }) => {
  await finishSetup(page)
  const card = await openAccount(page)
  await recordElsewhere(backend, person, -5_000)
  await card.getByLabel('What is the balance now?').fill('2900')
  await card.getByRole('button', { name: 'Save balance' }).click()
  await expect(card.getByText('$2,900', { exact: true })).toBeVisible()
  const l = await loadLedger(backend.db.client(person))
  expect(accountBalance(l, l.accounts[0]!.id)).toBe(290_000)
})

test('an app reopened the next morning dates a save as today', async ({ page, backend, person }) => {
  await finishSetup(page)
  await page.clock.setFixedTime(new Date(Date.now() - 24 * 3600_000))
  await page.reload()
  const card = await openAccount(page)
  await page.clock.setFixedTime(new Date())
  await comeBack(page)
  await card.getByLabel('What is the balance now?').fill('2900')
  await card.getByRole('button', { name: 'Save balance' }).click()
  await expect(card.getByText('$2,900', { exact: true })).toBeVisible()
  expect((await loadLedger(backend.db.client(person))).txns).toMatchObject([{ date: today() }])
})

test('an app left open past midnight loads again by itself', async ({ page, backend, person }) => {
  await finishSetup(page)
  const minute = 60_000
  let midnight = Math.floor(Date.now() / minute) * minute
  while (todayIn(TIMEZONE, new Date(midnight - 1)) !== addDays(today(), -1)) midnight -= minute
  await page.clock.install({ time: midnight - minute / 2 })
  await page.reload()
  await expect(heading(page, 'Every dollar has a job')).toBeVisible()
  await recordElsewhere(backend, person, 5_000)
  await page.clock.fastForward(2 * minute)
  await expect(heading(page, '$50 has no job yet')).toBeVisible()
})

test('an overdrawn account is corrected as overdrawn unless they say otherwise', async ({ page, backend, person }) => {
  await finishSetup(page)
  await recordElsewhere(backend, person, -310_000)
  await page.reload()
  const card = await openAccount(page)
  await expect(card.getByRole('checkbox', { name: 'This account is overdrawn' })).toBeChecked()
  await card.getByLabel('What is the balance now?').fill('80')
  await card.getByRole('button', { name: 'Save balance' }).click()
  await expect(card.getByText('You owe $80', { exact: true })).toBeVisible()
})
