import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { saveTransfer, finishCheckin, updateJob } from '../../data/writes.js'
import { saveCheckinPlace } from '../../data/checkins.js'
import { sendSuggestion } from '../../data/aiSuggestions.js'
import { aiKey, approve } from '../db/approved.js'
import { bankFile, chooseFile } from './bankFiles.js'
import { test } from './clock.js'
import { faint, faults } from './faults.js'
import { expect, heading, signIn } from './fixtures.js'
import { connected, usd, World, type Where } from './world.js'

// The states in the drawings of `docs/design/clean-look` that no other test reaches.

const SLOW = { timeout: 15_000 }
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
/** Nothing on the page is cut, covered, too small to press or too pale to read. */
const looksRight = async (page: Page) => expect([...(await faults(page)), ...(await faint(page))]).toEqual([])

/** $1,000 in checking, which Dining and Rent hold all of. */
async function world(where: Where, today?: string): Promise<World> {
  const w = new World(where)
  if (today) w.today = today
  await w.account('Everyday', 'checking', usd(1000))
  await w.job('Dining', 'spending', {}, usd(400))
  await w.job('Rent', 'bill', {}, usd(600))
  await w.ready()
  return w
}
async function open(page: Page, path = '/') {
  await signIn(page)
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  if (path !== '/') await page.goto(path)
}

test('a job added without a name says so under the field', async ({ page, backend, person }) => {
  await world({ backend, person })
  await open(page, '/jobs')
  await button(page, 'Add a job').click()
  await page.getByRole('main').getByRole('button', { name: 'Add job' }).click()
  await expect(page.getByText('Give the job a name.')).toBeVisible()
  await expect(page.getByLabel('Name', { exact: true })).toBeFocused()
  await looksRight(page)
})

test('Jobs says when more is assigned than there is, with the way to sort it out', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  await w.spend(null, usd(120))
  await open(page, '/jobs')
  await expect(page.locator('.free-money')).toContainText("You've assigned $120 more than you have")
  await looksRight(page)
  await page.getByRole('link', { name: 'Sort it out' }).click()
  await expect(heading(page, 'Give your money jobs')).toBeVisible()
})

test('new card charges above the cash there is are said on Home', async ({ page, backend, person }) => {
  const w = new World({ backend, person })
  await w.account('Everyday', 'checking', usd(1000))
  await w.account('Visa', 'card', 0)
  await w.job('Trip', 'goal', { target: usd(2000) }, usd(100))
  await w.spend(null, usd(1500), 'Visa')
  await w.ready()
  await open(page)
  await expect(page.getByText('new card charges are $500 more than your cash')).toBeVisible()
  await looksRight(page)
})

test('a balance corrected by hand is a balance adjustment in Activity', async ({ page, backend, person }) => {
  await world({ backend, person })
  await open(page, '/accounts')
  await button(page, 'Change Everyday').click()
  await page.getByLabel('What is the balance now?').fill('1040')
  await button(page, 'Save balance').click()
  await expect(page.getByText('$1,040.00', { exact: true }).first()).toBeVisible()
  await page.getByRole('navigation').getByRole('link', { name: 'Activity' }).click()
  await expect(page.getByText('Balance adjustment').first()).toBeVisible()
  await looksRight(page)
})

test('taking a transfer apart is asked first, in the panel of what it is about', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  await w.account('Rainy day', 'savings', usd(200))
  await saveTransfer(w.db, { fromAccountId: w.accounts.Everyday!, toAccountId: w.accounts['Rainy day']!, amount: usd(50), date: w.today, description: 'Set aside', key: randomUUID() })
  await open(page, `/activity/${(await w.load()).txns[0]!.id}`)
  await button(page, "It's not a transfer").click()
  await expect(page.locator('.card .inset').getByRole('heading', { name: 'Not a transfer' })).toBeVisible()
  await looksRight(page)
})

test('a move with no account chosen says so under the field', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  await w.account('Visa', 'card', 0)
  await w.spend('Dining', usd(30))
  await open(page, `/activity/${(await w.load()).txns[0]!.id}`)
  await button(page, "It's a move between my accounts").click()
  await button(page, 'Save as a transfer').click()
  await expect(page.getByText('Choose an account.', { exact: true })).toBeVisible()
  await looksRight(page)
})

test('with no account a bank file can go into, import leads to adding one', async ({ page, backend, person }) => {
  const w = new World({ backend, person })
  await w.account('House', 'property', usd(200_000))
  await w.job('Dining', 'spending')
  await w.ready()
  await open(page, '/activity/import')
  await expect(page.getByText('Bank files go into one of those.')).toBeVisible()
  await expect(page.getByLabel('Bank file (CSV)')).toHaveCount(0)
  await looksRight(page)
  await page.getByRole('main').getByRole('link', { name: 'Add an account' }).click()
  await expect(heading(page, 'Accounts')).toBeVisible()
})

test('a bank file still being read says so, and columns that give nothing do too', async ({ page, backend, person }) => {
  await world({ backend, person })
  await open(page, '/activity/import')
  await page.getByLabel('Which account is it from?').selectOption({ label: 'Everyday' })
  await page.evaluate(() => {
    const read = Blob.prototype.arrayBuffer
    Blob.prototype.arrayBuffer = async function () {
      await new Promise<void>((go) => Object.assign(window, { goOn: go }))
      return read.call(this)
    }
  })
  await chooseFile(page, bankFile('odd-names'))
  await expect(page.getByText('Reading...', { exact: true })).toBeVisible()
  await looksRight(page)
  await page.evaluate(() => (window as unknown as { goOn: () => void }).goOn())
  await page.getByLabel('Date', { exact: true }).selectOption('What')
  await page.getByLabel('Description', { exact: true }).selectOption('When')
  await page.getByLabel('Amount', { exact: true }).selectOption('How much')
  await page.getByLabel('How are the dates written?').selectOption('MDY')
  await expect(page.getByText('No transactions could be read with these columns. Try choosing others.')).toBeVisible()
  await looksRight(page)
})

test('the address for an AI is copied, or the person is told how to do it', async ({ page, context, backend, person }) => {
  await world({ backend, person })
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await open(page, '/settings')
  await button(page, 'Copy the address').click()
  await expect(page.getByText('Copied.', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/api\/mcp$/)
  await looksRight(page)
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error('refused'))
  })
  await button(page, 'Copy the address').click()
  await expect(page.getByText("It couldn't be copied. Select the address and copy it yourself.")).toBeVisible()
  await looksRight(page)
})

test('coming back to choose a promise when there is one already says why there is none to make', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person }, '2027-01-03')
  await clock.to('2027-01-16T18:00:00Z', w)
  await finishCheckin(w.db, {
    dueDate: '2027-01-10', finishedOn: w.today, settled: null, key: randomUUID(),
    next: { kind: 'limit', targetId: w.jobs.Dining!, amount: usd(80), text: 'Dining under $80', payTold: null },
  })
  await clock.to('2027-01-17T18:00:00Z', w)
  await saveCheckinPlace(w.db, { dueDate: '2027-01-17', step: 'make_promise' })
  await open(page, '/check-in')
  await expect(page.getByText('There is already a promise for this week, so there is none to make.')).toBeVisible()
  await looksRight(page)
})

test('a check-in that ended with more given than there was says how much', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person }, '2027-01-03')
  await clock.to('2027-01-10T18:00:00Z', w)
  await w.spend(null, usd(120))
  await open(page, '/check-in')
  await button(page, 'Continue').click()
  // Finished on another device meanwhile.
  await finishCheckin(w.db, { dueDate: w.today, finishedOn: w.today, settled: null, next: null, key: randomUUID() })
  await page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.getByText('Your jobs were given $120 more than you had. You can sort that out from Home.')).toBeVisible()
  await looksRight(page)
})

test('signed out while it is not known whether the account was deleted, the front page says so', async ({ page, backend, person, network }) => {
  await world({ backend, person })
  await open(page, '/settings/delete-account')
  network.fail('POST', '/api/account-delete', 'lost')
  await page.getByLabel('Type "delete" to confirm').fill('delete')
  await button(page, 'Delete my account for good').click()
  await expect(page.getByRole('alert')).toContainText("couldn't confirm")
  await page.getByRole('link', { name: 'Settings', exact: true }).first().click()
  await button(page, 'Sign out').click()
  await expect(page.getByRole('alert')).toHaveText("We couldn't confirm that your account was deleted. If you sign in again and your money is still here, it wasn't.")
  await expect(button(page, 'Continue with Google')).toBeVisible()
  await looksRight(page)
})

test('an app whose address looks like another is pointed out before it is let in', async ({ page, backend }) => {
  const id = backend.askToConnect({ id: randomUUID(), name: 'Helper', backTo: 'https://xn--pple-43d.test/cb' })
  await page.goto(`/oauth/consent?authorization_id=${id}`)
  await button(page, 'Continue with Google').click()
  await expect(page.getByText('This name uses letters that can pass for others, so it may be made to look like a site you know.')).toBeVisible()
  await looksRight(page)
})

test('ending what is left of an AI can fail, and says it still has no access', async ({ page, backend, person, network }) => {
  await world({ backend, person })
  await connected({ backend, person }, 'Helper')
  await open(page, '/settings')
  network.fail('DELETE', '/user/oauth/grants')
  await button(page, 'Disconnect Helper').click()
  await button(page, 'Disconnect').click()
  const finish = button(page, 'Finish disconnecting Helper')
  await finish.waitFor()
  network.fail('DELETE', '/user/oauth/grants')
  await finish.click()
  await expect(page.getByText("That didn't go through. It still has no access to your money. Try again.")).toBeVisible()
  await looksRight(page)
})

test('an undo that was never sent says that it is not undone', async ({ page, backend, person, network }) => {
  const w = await world({ backend, person })
  const { who } = await connected({ backend, person }, 'Claude')
  const change = { type: 'change_job', job_id: w.jobs.Rent!, fields: ['name'], name: 'Rent and water' }
  const { id } = await sendSuggestion(backend.db.client(who), { kind: 'plan', group: null, reason: null, changes: [change] }, aiKey())
  await approve(backend.db, person, id)
  await updateJob(w.db, w.jobs.Rent!, { name: 'Home' }, { today: w.today })
  await open(page, '/settings/ai-log')
  network.fail('POST', '/undo_conflicts')
  await button(page, /^Undo/).click()
  await expect(page.getByRole('alert')).toContainText("That didn't go through, so it isn't undone. Try again.", SLOW)
  await looksRight(page)
})
