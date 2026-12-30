import type { Page } from '@playwright/test'
import { accountBalance, summary } from '../../core/src/ledger.js'
import { addAccount as saveAccount, updateAccount } from '../../data/accounts.js'
import { loadLedger } from '../../data/loadLedger.js'
import { faint, faults } from './faults.js'
import { addAccount, expect, finishSetup, heading, signIn, test } from './fixtures.js'
import { today, usd, World, type Where } from './world.js'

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
  await expect(cardOf(page, 'Index fund').getByText('$1,100.00', { exact: true })).toBeVisible()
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

async function several(page: Page, where: Where) {
  const w = new World(where)
  await w.account('Everyday', 'checking', usd(5757.73))
  await w.account('Travel card', 'card', usd(-2205.1), usd(1500))
  await w.account('Car loan', 'loan', usd(-9120))
  await w.account('Retirement', 'investment', usd(31240))
  await w.ready()
  await signIn(page)
  await page.getByRole('link', { name: 'Accounts' }).click()
  await expect(heading(page, 'Accounts')).toBeFocused()
}

test('a line opens in place from anywhere on it, and closes again', async ({ page, backend, person }) => {
  await several(page, { backend, person })
  const line = cardOf(page, 'Everyday').locator('.account-line')
  await line.click({ position: { x: 20, y: 20 } })
  await expect(page.getByRole('button', { name: 'Close Everyday' })).toHaveAttribute('aria-expanded', 'true')
  await expect(cardOf(page, 'Everyday').locator('.inset').getByLabel('What is the balance now?')).toBeVisible()
  await expect(page.locator('.card .card')).toHaveCount(0)
  await line.click({ position: { x: 20, y: 20 } })
  await expect(page.getByRole('button', { name: 'Change Everyday' })).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByLabel('What is the balance now?')).toHaveCount(0)
})

test('money owed is a minus to see and "You owe" to hear', async ({ page, backend, person }) => {
  await several(page, { backend, person })
  const amount = cardOf(page, 'Travel card').locator('.amount')
  await expect(amount.locator('[aria-hidden=true]')).toHaveText('\u2212$2,205.10')
  await expect(amount.locator('.unseen')).toHaveText('You owe $2,205.10')
  const heard = await cardOf(page, 'Travel card').ariaSnapshot()
  expect(heard).toContain('You owe $2,205.10')
  expect(heard).not.toContain('\u2212$2,205.10')
  await expect(cardOf(page, 'Travel card')).toContainText('$1,500.00 of it over time')
})

test('net worth is first on a phone and beside the accounts on a desktop, and typing survives the change', async ({ page, backend, person }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await several(page, { backend, person })
  const parts = page.getByRole('main').getByRole('heading', { level: 2 })
  await expect(parts).toHaveText(['Net worth', 'Money to give jobs', 'Net worth only', 'Net worth over time'])
  await expect(page.getByRole('region', { name: 'Net worth' })).toContainText('$25,672.63')
  await page.getByRole('button', { name: 'Change Everyday' }).click()
  await page.getByLabel('What is the balance now?').fill('5000')
  await page.setViewportSize({ width: 1280, height: 844 })
  await expect(parts).toHaveText(['Money to give jobs', 'Net worth only', 'Net worth', 'Net worth over time'])
  await expect(page.getByLabel('What is the balance now?')).toHaveValue('5000')
})

for (const text of [16, 32]) {
  test(`Accounts fits every width with text of ${text}px`, async ({ page, backend, person }) => {
    await several(page, { backend, person })
    const db = backend.db.client(person)
    const none = { startDate: today, startCarriedDebt: 0 }
    const old = await saveAccount(db, { ...none, name: 'Holiday savings', kind: 'savings', startBalance: 0 }, crypto.randomUUID())
    await updateAccount(db, old.id, { archived: true })
    await saveAccount(db, { ...none, name: 'House sale', kind: 'savings', startBalance: 123456789 }, crypto.randomUUID())
    // Owed, so that the largest figure has a minus too.
    await saveAccount(db, { ...none, name: 'House loan', kind: 'loan', startBalance: -246913578 }, crypto.randomUUID())
    await page.reload()
    await expect(page.getByRole('button', { name: 'Bring back Holiday savings' })).toBeVisible()
    await expect(page.getByText('$1,234,567.89', { exact: true }).first()).toBeVisible()
    const browser = await page.context().newCDPSession(page)
    await browser.send('Page.setFontSizes', { fontSizes: { standard: text } })
    await page.getByRole('button', { name: 'Change Travel card' }).click()
    // A sign stays on one line with what is typed after it, so both fields are equally tall.
    await page.setViewportSize({ width: 320, height: 844 })
    const fields = await page.locator('.changes .box').evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().height)))
    expect(fields).toHaveLength(2)
    expect(fields[0]).toBe(fields[1])
    // Folded, it is still a table to a screen reader.
    const over = page.getByRole('table', { name: 'An account counts from the day you added it.' })
    await expect(over.getByRole('row', { name: 'Today \u2212$1,208,895.26' })).toBeVisible()
    for (const width of [320, 390, 900, 1280]) {
      await page.setViewportSize({ width, height: 844 })
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme })
        expect([...(await faults(page)), ...(await faint(page))], `${width} ${colorScheme}`).toEqual([])
      }
    }
  })
}
