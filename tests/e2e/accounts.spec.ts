import type { Page } from '@playwright/test'
import { accountBalance, summary } from '../../core/src/ledger.js'
import { loadLedger } from '../../data/loadLedger.js'
import { addAccount, expect, finishSetup, heading, signIn, test } from './fixtures.js'

const cardOf = (page: Page, name: string) =>
  page.getByRole('listitem').filter({ has: page.getByRole('heading', { name, exact: true }) })

async function openAccounts(page: Page) {
  await finishSetup(page)
  await page.getByRole('link', { name: 'Accounts' }).click()
  await expect(heading(page, 'Accounts')).toBeFocused()
}

test('correcting an everyday balance adds an adjustment you can see, and changes free money', async ({ page, backend, person }) => {
  await openAccounts(page)
  await page.getByRole('button', { name: 'Change Everyday' }).click()
  const card = cardOf(page, 'Everyday')
  await card.getByLabel('What is the balance now?').fill('3000')
  await card.getByRole('button', { name: 'Save balance' }).click()
  await expect(card.getByText("It's already $3,000")).toBeVisible()
  await card.getByLabel('What is the balance now?').fill('3,120.50')
  await card.getByRole('button', { name: 'Save balance' }).click()
  await expect(card.getByText('$3,120.50', { exact: true })).toBeVisible()

  const { txns } = await loadLedger(backend.db.client(person))
  expect(txns).toMatchObject([{ amount: 12_050, description: 'Balance adjustment', counted: true, splits: [{ jobId: null }] }])
  await page.getByRole('link', { name: 'Home' }).click()
  await expect(heading(page, '$120.50 has no job yet')).toBeVisible()
})

test('a card is corrected with what is owed, and a tracked account with a new balance', async ({ page, backend, person }) => {
  await openAccounts(page)
  await page.getByRole('button', { name: 'Add an account' }).click()
  await addAccount(page, 'Credit card', 'Visa', '500', 'over time')
  await page.getByRole('button', { name: 'Add an account' }).click()
  await addAccount(page, 'Investment', 'Index fund', '1000')

  await page.getByRole('button', { name: 'Change Visa' }).click()
  await cardOf(page, 'Visa').getByLabel('What do you owe now?').fill('450')
  await cardOf(page, 'Visa').getByRole('button', { name: 'Save balance' }).click()
  await expect(cardOf(page, 'Visa').getByText('You owe $450', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Change Index fund' }).click()
  await cardOf(page, 'Index fund').getByLabel('What is the balance now?').fill('1100')
  await cardOf(page, 'Index fund').getByRole('button', { name: 'Save balance' }).click()
  await expect(cardOf(page, 'Index fund').getByText('$1,100', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Net worth' })).toContainText('$3,650')

  const l = await loadLedger(backend.db.client(person))
  const fund = l.accounts.find((a) => a.name === 'Index fund')!
  expect(accountBalance(l, fund.id)).toBe(110_000)
  expect(l.txns.filter((t) => t.accountId === fund.id)).toEqual([])
  // The old card balance was never part of free money, so paying it down adds none.
  expect(summary(l).noJobYet).toBe(0)
})

test('an account can be renamed, and archived once empty', async ({ page }) => {
  await openAccounts(page)
  await page.getByRole('button', { name: 'Change Everyday' }).click()
  const card = cardOf(page, 'Everyday')
  await expect(card.getByText('once its balance is zero')).toBeVisible()
  await card.getByLabel('Name', { exact: true }).fill('Main account')
  await card.getByRole('button', { name: 'Save name' }).click()
  await expect(cardOf(page, 'Main account')).toBeVisible()
  await page.getByRole('button', { name: 'Close Main account' }).click()

  await page.getByRole('button', { name: 'Add an account' }).click()
  await addAccount(page, 'Cash', 'Wallet', '0')
  await page.getByRole('button', { name: 'Change Wallet' }).click()
  await page.getByRole('button', { name: 'Archive Wallet' }).click()
  await expect(page.getByRole('heading', { name: 'Archived' })).toBeVisible()
  await page.getByRole('button', { name: 'Bring back Wallet' }).click()
  await expect(page.getByRole('button', { name: 'Change Wallet' })).toBeVisible()
})

test('the tabs and the address bar agree', async ({ page }) => {
  await openAccounts(page)
  await expect(page).toHaveURL(/\/accounts$/)
  await page.getByRole('link', { name: 'Jobs' }).click()
  await expect(heading(page, 'Jobs')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Jobs' })).toHaveAttribute('aria-current', 'page')
  await page.goBack()
  await expect(heading(page, 'Accounts')).toBeVisible()
  await page.reload()
  await expect(heading(page, 'Accounts')).toBeVisible()
})

test('a field says what is wrong with an outline, an icon and words', async ({ page }) => {
  await signIn(page)
  await expect(heading(page, 'Add your accounts')).toBeVisible()
  const name = page.getByLabel('Name', { exact: true })
  const box = page.locator('.box', { has: name })
  const edge = () => box.evaluate((e) => getComputedStyle(e).borderTopColor)
  await page.emulateMedia({ colorScheme: 'light' })
  expect(await edge()).toBe('rgb(123, 135, 131)')
  expect((await box.boundingBox())!.height).toBeGreaterThanOrEqual(46)
  await page.getByRole('button', { name: 'Add account' }).click()
  await expect(name).toHaveAttribute('aria-invalid', 'true')
  expect(await edge()).toBe('rgb(166, 61, 47)')
  await expect(page.locator('.problem').first().locator('svg')).toBeVisible()
})
