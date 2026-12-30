import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { sendSuggestion } from '../../data/aiSuggestions.js'
import { addTxns, type FinishCheckin } from '../../data/writes.js'
import { aiKey } from '../db/approved.js'
import { DAY0, test } from './clock.js'
import { addAccount, CLIENT_URL, expect, heading, signIn } from './fixtures.js'
import { connected, screensOf, usd, World, type Where } from './world.js'

// Pictures of every screen, with the money in the drawings of `docs/design/clean-look`, to compare the two by eye.
test.skip(!process.env.PICTURES, 'Only to look at: PICTURES=1 npx playwright test tests/e2e/pictures.spec.ts')
test.setTimeout(120_000)

/** The person in the drawings, on Monday, Jan 4. All invented. */
async function living(where: Where, promise?: (w: World) => FinishCheckin['next']): Promise<World> {
  const w = new World(where)
  w.today = DAY0
  await w.account('Everyday', 'checking', usd(6214.38))
  await w.account('Savings', 'savings', usd(8450))
  await w.account('Travel card', 'card', usd(-2140.6), usd(1500))
  await w.account('Car loan', 'loan', usd(-9120))
  await w.account('Retirement', 'investment', usd(31240))
  await w.job('Rent', 'bill', { target: usd(1650), dueDate: '2027-02-01', repeat: 'monthly' }, usd(1650))
  await w.job('Electric', 'bill', { target: usd(140), dueDate: '2027-01-18', repeat: 'monthly' }, usd(60))
  await w.job('Phone', 'bill', { target: usd(75), dueDate: '2027-01-22', repeat: 'monthly' }, usd(75))
  await w.job('Groceries', 'spending', { target: usd(520) }, usd(520))
  await w.job('Dining', 'spending', { target: usd(200) }, usd(120))
  await w.job('Gas', 'spending', { target: usd(160) }, usd(160))
  await w.job('Emergency fund', 'goal', { target: usd(10000) }, usd(6200))
  await w.job('Trip to Lisbon', 'goal', { target: usd(3200), dueDate: '2027-06-01' }, usd(1400))
  const bought = [
    ['Corner Market', '2027-01-03', 84.12, 'Groceries', 'Everyday'],
    ['Fuel Stop', '2027-01-02', 52.3, 'Gas', 'Everyday'],
    ['Noodle House', '2027-01-02', 38.5, 'Dining', 'Travel card'],
    ['Farm Stand', '2027-01-01', 41.75, 'Groceries', 'Everyday'],
    ['Taqueria', '2026-12-31', 26, 'Dining', 'Travel card'],
    ['Bakery', '2026-12-30', 72.4, 'Dining', 'Everyday'],
    ['Corner Market', '2026-12-28', 131.08, 'Groceries', 'Everyday'],
    ['Phone Company', '2026-12-27', 75, 'Phone', 'Everyday'],
  ] as const
  const rows = bought.map(([merchant, date, dollars, job, account]) => ({
    accountId: w.accounts[account]!, date, amount: -usd(dollars), description: merchant, merchant, confirmed: merchant !== 'Phone Company', counted: true,
    splits: [{ jobId: w.jobs[job]!, amount: -usd(dollars) }],
  }))
  await addTxns(w.db, rows, randomUUID())
  const { who } = await connected(where, 'Claude')
  const cafe = { type: 'add_transaction', account_id: w.accounts.Everyday!, date: DAY0, amount: -usd(12.5), description: 'Corner Cafe', job_id: w.jobs.Dining! }
  await sendSuggestion(where.backend.db.client(who), { kind: 'purchases', group: null, reason: null, changes: [cafe] }, aiKey())
  await w.ready(promise?.(w))
  // So that like is compared with like.
  expect(await w.free()).toBe(usd(3821.88))
  expect(await w.holds('Dining')).toBe(usd(-16.9))
  return w
}

async function picture(page: Page, screen: string) {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByText('Loading...')).toHaveCount(0)
  await page.evaluate(() => document.fonts.ready.then(() => {}))
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
    await page.screenshot({ path: `test-results/pictures/${test.info().project.name}-${scheme}-${screen}.png`, fullPage: true })
  }
}
/** "/jobs/1b2c..." as "jobs-electric". */
const named = (w: World, path: string) => {
  const job = Object.entries(w.jobs).find(([, id]) => path.endsWith(id))
  if (job) return `jobs-${job[0].toLowerCase().replaceAll(' ', '-')}`
  return path === '/' ? 'home' : path.slice(1).replace(/[0-9a-f]{8}-[0-9a-f-]+$/, 'purchase').replaceAll('/', '-')
}

test('every main screen, and consent', async ({ page, backend, person, clock }) => {
  const w = await living({ backend, person })
  await clock.to('2027-01-04T15:41:00Z')
  await signIn(page)
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  // The bill in the drawings is this one.
  const list = screensOf({ jobs: { ...w.jobs, 'Rent or mortgage': w.jobs.Electric! } }, (await w.load()).txns.find((t) => t.merchant === 'Bakery')!.id)
  for (const path of list) {
    await page.goto(path)
    await picture(page, named(w, path))
  }
  await page.goto(`/oauth/consent?authorization_id=${backend.askToConnect({ id: randomUUID(), name: 'ChatGPT', backTo: `${CLIENT_URL}/cb` })}`)
  await expect(page.getByText('What may it do?')).toBeVisible()
  await picture(page, 'consent')
})

test('every step of the check-in', async ({ page, backend, person, clock }) => {
  const w = await living({ backend, person }, (w) => ({ kind: 'limit', targetId: w.jobs.Dining!, amount: usd(120), text: 'Dining under $120', payTold: null }))
  await clock.to('2027-01-10T18:00:00Z', w)
  await signIn(page)
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  await page.goto('/')
  await picture(page, 'home-check-in-due')
  await page.goto('/check-in')
  const steps = ['Catch up with your bank', 'Things to check', 'Cover overspending', 'Give your money jobs', 'How did your promise go?', "This week's promise"]
  for (const [at, step] of steps.entries()) {
    await expect(heading(page, step)).toBeVisible()
    if (at === steps.length - 1) await page.getByRole('radio').first().check()
    await picture(page, `check-in-${at + 1}`)
    await page.locator('.end .button').first().click()
  }
  await expect(heading(page, 'Your check-in is done')).toBeVisible()
  await picture(page, 'check-in-done')
})

test('the front page, and every step of setup', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible()
  await picture(page, 'front')
  const on = page.locator('.end .button').first()
  await signIn(page)
  await expect(heading(page, 'Add your accounts')).toBeVisible()
  await picture(page, 'setup-1-none')
  await addAccount(page, 'Checking', 'Everyday', '6214.38')
  await picture(page, 'setup-1')
  await on.click()
  await expect(heading(page, 'Pick some jobs')).toBeVisible()
  for (const name of ['Rent or mortgage', 'Groceries', 'Emergency fund']) await page.getByRole('checkbox', { name }).check()
  await picture(page, 'setup-2')
  await on.click()
  await expect(heading(page, 'Give your money jobs')).toBeVisible()
  await picture(page, 'setup-3')
  await on.click()
  await expect(heading(page, 'Pick your check-in day')).toBeVisible()
  await picture(page, 'setup-4')
})
