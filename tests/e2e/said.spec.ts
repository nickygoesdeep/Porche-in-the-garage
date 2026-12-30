import type { Page } from '@playwright/test'
import { faults } from './faults.js'
import { addAccount, expect, heading, signIn, test } from './fixtures.js'
import { today, usd, World, type Where } from './world.js'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const said = (page: Page, text: string | RegExp) => page.getByRole('status').filter({ hasText: text })
const cardOf = (page: Page, name: string) => page.getByRole('listitem').filter({ has: page.getByRole('heading', { name, exact: true }) })

async function world(where: Where) {
  const w = new World(where)
  await w.account('Everyday', 'checking', usd(1000))
  await w.job('Groceries', 'spending', { target: usd(400) })
  await w.job('Dining', 'spending', { target: usd(200) })
  await w.ready()
  return w
}

test('Accounts says what was saved, and focus is never lost', async ({ page, backend, person }) => {
  await world({ backend, person })
  await signIn(page)
  await page.getByRole('link', { name: 'Accounts' }).click()

  await button(page, 'Add an account').click()
  await addAccount(page, 'Credit card', 'Visa', '500', 'over time')
  await expect(said(page, 'Visa is added.')).toBeVisible()
  await expect(button(page, 'Add an account')).toBeFocused()

  await button(page, 'Change Visa').click()
  await page.getByLabel('What do you owe now?').fill('450')
  await button(page, 'Save balance').click()
  await expect(said(page, 'You owe $450 on Visa now.')).toBeVisible()
  await expect(button(page, 'Save balance')).toBeFocused()
  await page.getByLabel('What do you owe now?').fill('450')
  await button(page, 'Save balance').click()
  await expect(page.getByText("It's already $450")).toBeVisible()
  await expect(page.getByLabel('What do you owe now?')).toBeFocused()

  await cardOf(page, 'Visa').getByLabel('Name', { exact: true }).fill('Blue card')
  await button(page, 'Save name').click()
  await expect(said(page, "It's called Blue card now.")).toBeVisible()
  await expect(button(page, 'Save name')).toBeFocused()
  await button(page, 'Close Blue card').click()

  await button(page, 'Add an account').click()
  await addAccount(page, 'Cash', 'Wallet', '0')
  await button(page, 'Change Wallet').click()
  await button(page, 'Archive Wallet').click()
  await expect(said(page, 'Wallet is archived.')).toBeVisible()
  await expect(heading(page, 'Accounts')).toBeFocused()
  await button(page, 'Bring back Wallet').click()
  await expect(said(page, 'Wallet is back.')).toBeVisible()
  await expect(heading(page, 'Accounts')).toBeFocused()
  expect(await faults(page)).toEqual([])
})

test('setup says what was added, changed and removed, and focus is never lost', async ({ page }) => {
  await signIn(page)
  await addAccount(page, 'Checking', 'Everyday', '3000')
  await expect(said(page, 'Everyday is added.')).toBeVisible()
  await expect(button(page, 'Add account')).toBeFocused()
  await button(page, 'Change Everyday').click()
  await expect(page.getByRole('heading', { name: 'Change Everyday' })).toBeFocused()
  await cardOf(page, 'Everyday').getByLabel(/^How much/).fill('2000')
  await button(page, 'Save').click()
  await expect(said(page, 'Everyday is changed.')).toBeVisible()
  await expect(button(page, 'Change Everyday')).toBeFocused()
  await addAccount(page, 'Cash', 'Wallet', '20')
  await button(page, 'Remove Wallet').click()
  await expect(said(page, 'Wallet is removed.')).toBeVisible()
  await expect(heading(page, 'Add your accounts')).toBeFocused()
})

test('Give says where the money went, and focus goes to the next suggestion', async ({ page, backend, person }) => {
  await world({ backend, person })
  await signIn(page)
  await page.getByRole('main').getByRole('link', { name: 'Give it a job' }).click()
  const suggestions = page.locator('.suggestion')
  const count = await suggestions.count()
  expect(count).toBeGreaterThan(1)
  await button(page, /^Give \$400 to Groceries/).click()
  await expect(said(page, '$400 given to Groceries.')).toBeVisible()
  await expect(suggestions).toHaveCount(count - 1)
  await expect(suggestions.first()).toBeFocused()
  for (let left = count - 1; left > 0; left--) {
    await suggestions.first().click()
    await expect(suggestions).toHaveCount(left - 1)
  }
  await expect(heading(page, 'Give every dollar a job')).toBeFocused()
})

test('Home says that money was taken back, though its suggestions go with it', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  await w.assign(null, 'Dining', usd(1000))
  await w.spend(null, usd(100))
  await signIn(page)
  await button(page, /^Take \$100 back from Dining/).click()
  await expect(said(page, '$100 taken back from Dining.')).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
})

test('money freed from an archived job, and a new job, are said', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  await w.assign(null, 'Dining', usd(100))
  await backend.db.as(person, (sql) => sql(`update jobs set archived = true where id = $1`, [w.jobs.Dining!]))
  await signIn(page)
  await page.getByRole('link', { name: 'Jobs' }).first().click()
  await page.getByRole('main').getByRole('link', { name: /^Dining/ }).click()
  await button(page, 'Free $100').click()
  await expect(said(page, 'The money in it is free now.')).toBeVisible()
  await expect(heading(page, 'Dining')).toBeFocused()
  await button(page, 'Bring it back').click()
  await expect(said(page, 'Brought back.')).toBeVisible()
  await expect(heading(page, 'Dining')).toBeFocused()
  await page.getByRole('link', { name: 'Jobs' }).first().click()
  await button(page, 'Add a job').click()
  await page.getByLabel('Name', { exact: true }).fill('Haircuts')
  await button(page, 'Add job').click()
  await expect(said(page, 'Haircuts is added.')).toBeVisible()
})

test('several notices are told apart, and closing them one by one keeps focus', async ({ page, backend, person, network }) => {
  const w = await world({ backend, person })
  await signIn(page)
  const goTo = (name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name }).click()
  for (const [amount, refuse] of [['900', false], ['800', true]] as const) {
    await goTo('Accounts')
    await button(page, 'Change Everyday').click()
    await page.getByLabel('What is the balance now?').fill(amount)
    const release = network.hold('/rpc/correct_balance')
    await button(page, 'Save balance').click()
    await goTo('Jobs')
    if (refuse) await backend.db.as(person, (sql) => sql(`select correct_balance($1, 0, '${today}', $2)`, [w.accounts.Everyday!, crypto.randomUUID()]))
    if (refuse) await backend.db.as(person, (sql) => sql(`update accounts set archived = true where id = $1`, [w.accounts.Everyday!]))
    release(refuse ? 'sent' : 'dropped')
    await expect(button(page, /^Dismiss/)).toHaveCount(refuse ? 2 : 1)
  }
  await expect(button(page, 'Dismiss')).toHaveCount(0)
  const names = await button(page, /^Dismiss: /).evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')))
  expect(new Set(names).size).toBe(2)
  await button(page, /^Dismiss: /).first().click()
  await expect(button(page, /^Dismiss: /)).toBeFocused()
  await button(page, /^Dismiss: /).click()
  await expect(heading(page, 'Jobs')).toBeFocused()
})

test('two notices with the same words can be told apart by their buttons', async ({ page, backend, person, network }) => {
  await world({ backend, person })
  await signIn(page)
  const goTo = (name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name }).click()
  for (const count of [1, 2]) {
    await goTo('Accounts')
    await button(page, 'Change Everyday').click()
    await page.getByLabel('What is the balance now?').fill('900')
    network.fail('POST', '/rpc/correct_balance')
    const release = network.hold('/rpc/correct_balance')
    await button(page, 'Save balance').click()
    await goTo('Jobs')
    release('sent')
    await expect(page.locator('.dismiss')).toHaveCount(count)
  }
  const texts = await page.locator('.notice', { has: page.locator('.dismiss') }).locator('p').allTextContents()
  expect(new Set(texts).size).toBe(1)
  const names = await button(page, /^Dismiss: /).evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')))
  expect(new Set(names).size).toBe(2)
})

test('money owed is said as "You owe" wherever a balance is', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  await w.account('Visa', 'card', usd(-500), usd(500))
  const debt = await w.job('Visa debt', 'debt', { accountId: w.accounts.Visa! })
  await signIn(page)
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  await page.goto(`/jobs/${debt}`)
  await expect(page.getByText('Card balance')).toBeVisible()
  await expect(page.getByText('You owe $500', { exact: true })).toBeVisible()
  await expect(page.locator('dd [aria-hidden=true]').filter({ hasText: '\u2212$500.00' })).toHaveCount(1)
})
