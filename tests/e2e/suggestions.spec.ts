import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { addDays, addMonths, formatDay, formatDueDay } from '../../core/src/dates.js'
import { declineSuggestion, loadSuggestions, sendSuggestion, type SuggestionKind } from '../../data/aiSuggestions.js'
import { connectAgent, disconnectAgent } from '../../data/agents.js'
import { addTxns, deleteTxn, updateJob } from '../../data/writes.js'
import { aiKey } from '../db/approved.js'
import { faint, faults } from './faults.js'
import { expect, heading, notices, signIn, test } from './fixtures.js'
import { usd, World, type Where } from './world.js'

/** Reading is tried again by supabase-js itself, three more times, waiting longer each time. */
const TRIES = 4
const SLOW = { timeout: 15_000 }
const CHANGED = 'Your figures have changed. Look again, then approve.'
const NO_ANSWER = "We got no answer, and it isn't saved so far. Look again before trying again."
const ALREADY = 'That was already approved.'
const TITLE = 'Suggestions from your AIs'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const card = (page: Page, title: string) => page.getByRole('listitem').filter({ has: page.getByRole('heading', { level: 3, name: title, exact: true }) })
const together = (page: Page, n: number) => page.locator('.card').filter({ has: page.getByRole('heading', { name: `All ${n} together` }) })
/** A line of the table of figures. Its cells say Now and After themselves, for when it is folded. */
const figure = (label: string, now: string, after: string) => `${label}Now ${now}After ${after}`
const filled = (page: Page) => page.locator('.decide button.button:not(.outline):not(.text)')
const said = (page: Page, text: string | RegExp) => page.getByRole('status').filter({ hasText: text })

async function world(where: Where): Promise<World> {
  const w = new World(where)
  await w.account('Everyday', 'checking', usd(1000))
  await w.job('Rent', 'bill', { target: usd(400) })
  await w.job('Dining', 'spending', {}, usd(50))
  await w.ready()
  return w
}

/** An AI that this person lets suggest. */
async function helper({ backend, person }: Where, name = 'Claude') {
  const clientId = randomUUID()
  await connectAgent(backend.db.client(person), { clientId, name, access: 'suggest' })
  const db = backend.db.client({ ...person, client_id: clientId })
  const suggest = async (kind: SuggestionKind, changes: object[], group: string | null = null, reason: string | null = null) =>
    (await sendSuggestion(db, { kind, group, reason, changes }, aiKey())).id
  return { clientId, suggest }
}
type Helper = Awaited<ReturnType<typeof helper>>

const buy = (w: World, dollars: number, description = 'Corner Cafe', over: object = {}) =>
  ({ type: 'add_transaction', account_id: w.accounts.Everyday!, date: w.today, amount: -usd(dollars), description, job_id: w.jobs.Dining!, ...over })
const move = (to: string, dollars: number) => ({ type: 'move', from_job_id: null, to_job_id: to, amount: usd(dollars) })

/** A new job, money for it, and money for a job there is, sent in an unhelpful order. */
async function plan(ai: Helper, w: World, rent = 250) {
  const group = 'Pay off the card by June'
  await ai.suggest('plan', [move(w.jobs.Rent!, rent)], group)
  const tires = await ai.suggest('plan', [{ type: 'add_job', name: 'Tires', kind: 'goal', target: usd(600), due_date: '2027-06-01' }], group, "You said the tires won't last the summer.")
  await ai.suggest('plan', [move(tires, 150)], group)
  return tires
}

async function open(page: Page) {
  await signIn(page)
  await page.getByRole('link', { name: /has (a|\d+) suggestions?/ }).click()
  await expect(heading(page, TITLE)).toBeFocused()
}

test('Home shows a card only when something waits, and it opens the page', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  await signIn(page)
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  await expect(page.getByRole('main')).not.toContainText(/\bAIs?\b|suggest/i)
  await page.goto('/suggestions')
  await expect(page.getByText('Nothing is waiting for you.')).toBeVisible()
  await expect(page.locator('.decide a')).toHaveCount(1)
  await page.goto('/settings')
  await expect(page.getByRole('link', { name: /^Look over/ })).toHaveCount(0)

  const ai = await helper({ backend, person })
  await ai.suggest('purchases', [buy(w, 12)])
  await page.goto('/')
  const link = page.getByRole('link', { name: /^Claude has a suggestion/ })
  await expect(link).toContainText('Purchase: Corner Cafe, $12')
  await expect(link).toContainText('Nothing happens until you decide.')
  await link.click()
  await expect(heading(page, TITLE)).toBeFocused()
  await expect(page.getByText('Nothing here has happened yet. You decide.')).toBeVisible()
  await page.goto('/settings')
  await page.getByRole('link', { name: 'Look over 1 suggestion' }).click()
  await expect(heading(page, TITLE)).toBeFocused()
})

test('a suggestion from a disconnected AI is still there to decide', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  await ai.suggest('purchases', [buy(w, 12)])
  await disconnectAgent(w.db, ai.clientId)
  await open(page)
  await button(page, /^Approve/).click()
  await expect(said(page, 'Saved')).toBeVisible()
  expect(await w.holds('Dining')).toBe(usd(38))
})

test('approving saves it and says so, and focus goes to the next one', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  await ai.suggest('purchases', [buy(w, 12)], null, 'On your\u202E June statement.')
  await ai.suggest('plan', [move(w.jobs.Rent!, 100)])
  await open(page)
  const first = card(page, 'Purchase: Corner Cafe, $12')
  await expect(first).toContainText('Claude says “On your June statement.”')
  await expect(first).toContainText(figure('Everyday balance', '$1,000.00', '$988.00'))
  await expect(first).toContainText(figure('Dining holds', '$50.00', '$38.00'))
  expect(await w.free()).toBe(usd(950))
  await first.getByRole('button', { name: /^Approve/ }).click()
  await expect(said(page, 'Saved: Purchase: Corner Cafe, $12.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Move $100 to Rent' })).toBeFocused()
  expect(await w.holds('Dining')).toBe(usd(38))
  await button(page, /^Approve/).click()
  await expect(said(page, 'Saved: Move $100 to Rent.')).toBeVisible()
  await expect(heading(page, TITLE)).toBeFocused()
  await expect(page.getByText('Nothing is waiting for you.')).toBeVisible()
  await page.getByRole('link', { name: 'See what AIs have changed' }).click()
  await expect(page.getByText('Moved $100 from no job yet to Rent')).toBeVisible()
})

test('declining removes it, and changes nothing', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  const id = await ai.suggest('purchases', [buy(w, 12)])
  await ai.suggest('plan', [move(w.jobs.Rent!, 100)])
  await open(page)
  await button(page, /^Decline: Purchase/).click()
  await expect(said(page, 'Declined: Purchase: Corner Cafe, $12.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Move $100 to Rent' })).toBeFocused()
  await expect(page.locator('.decide li')).toHaveCount(1)
  await expect(page.getByRole('link', { name: 'See what AIs have changed' })).toHaveCount(0)
  expect((await loadSuggestions(w.db, [id]))[0]!.state).toBe('declined')
  expect((await w.load()).txns).toEqual([])
})

test('changing a part, or leaving one out, saves only what is left', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  await ai.suggest('purchases', [buy(w, 12), buy(w, 20, 'Book Nook'), buy(w, 7, 'Bakery')])
  await open(page)
  const it = page.locator('.decide li.card')
  await expect(it).toContainText(figure('Everyday balance', '$1,000.00', '$961.00'))
  await button(page, 'Change it: 3 purchases').click()
  await page.getByRole('checkbox', { name: 'Leave this out: Purchase: Book Nook, $20' }).check()
  await button(page, 'Change Purchase: Bakery, $7').click()
  await page.getByLabel('Amount', { exact: true }).fill('')
  await button(page, 'Use these changes').click()
  await expect(page.getByLabel('Amount', { exact: true })).toBeFocused()
  await page.getByLabel('Amount', { exact: true }).fill('9')
  await button(page, 'Use these changes').click()
  await expect(it).toContainText('Purchase: Bakery, $9')
  await expect(it).toContainText('You left out 1 other change.')
  await expect(it.locator('.change', { hasText: 'Bakery' })).toContainText('You changed this.')
  await expect(it.locator('.change', { hasText: 'Corner Cafe' })).not.toContainText('You changed this.')
  await expect(it).toContainText(figure('Everyday balance', '$1,000.00', '$979.00'))
  await expect(button(page, 'Change it: 2 purchases')).toBeFocused()
  expect((await w.load()).txns).toEqual([])
  await button(page, 'Approve: 2 purchases').click()
  await expect(said(page, 'Saved: 2 purchases.')).toBeVisible()
  expect((await w.load()).txns.map((t) => [t.merchant, t.amount, t.confirmed]).toSorted()).toEqual([['Bakery', -usd(9), false], ['Corner Cafe', -usd(12), false]])
})

test('what may be there already, or be suggested twice, is said and stops nothing', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  await addTxns(w.db, [{ accountId: w.accounts.Everyday!, date: w.today, amount: -usd(12.5), description: 'CORNER CAFE', merchant: 'Corner Cafe' }], randomUUID())
  const ai = await helper({ backend, person })
  await ai.suggest('purchases', [buy(w, 12.5, 'Cafe'), buy(w, 30, 'Books')], 'May')
  await ai.suggest('purchases', [buy(w, 30, 'Book shop')], 'May')
  await ai.suggest('purchases', [buy(w, 7, 'Bus')], 'May')
  await open(page)

  const known = page.getByText(`You may have this already: Corner Cafe, $12.50, ${formatDay(w.today, w.today)}`)
  await expect(known).toHaveCount(1)
  const twice = page.getByText(`This may be the same as in another suggestion here: Books, $30, ${formatDay(w.today, w.today)}`)
  await expect(twice).toHaveCount(1)
  await expect(together(page, 3)).toContainText('2 of these may be doubles. Each says so on its own card.')

  await button(page, /^Change it: 2 purchases/).click()
  await page.getByRole('checkbox', { name: 'Leave this out: Purchase: Cafe, $12.50' }).check()
  await button(page, 'Use these changes').click()
  await expect(known).toHaveCount(0)
  await expect(together(page, 3)).toContainText('1 of these may be a double. It says so on its own card.')
  await button(page, 'Approve all 3').click()
  await expect(said(page, 'All 3 saved.')).toBeVisible()
})

test('leaving everything out, or cancelling, changes nothing', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  await ai.suggest('purchases', [buy(w, 12), buy(w, 20, 'Book Nook')])
  await open(page)
  await button(page, /^Change it/).click()
  for (const box of await page.getByRole('checkbox').all()) await box.check()
  await button(page, 'Use these changes').click()
  await expect(page.getByRole('alert')).toContainText('Nothing is left to approve.')
  await button(page, 'Cancel').click()
  await expect(button(page, 'Approve: 2 purchases')).toBeVisible()
})

test('the starting balance question is answered in place', async ({ page, backend, person }) => {
  const w = new World({ backend, person })
  await w.account('Everyday', 'checking', usd(1000), 0, w.today)
  await w.job('Dining', 'spending', {}, usd(50))
  await w.ready()
  const ai = await helper({ backend, person })
  await ai.suggest('purchases', [buy(w, 12), buy(w, 20, 'Book Nook', { in_start: false })])
  await open(page)
  await expect(page.getByText('Say whether the starting balance already includes this.')).toHaveCount(1)
  await expect(button(page, /^Approve/)).toHaveCount(0)
  await page.getByRole('radio', { name: 'No, count it' }).check()
  await expect(page.getByText('Say whether')).toHaveCount(0)
  await expect(page.getByRole('radio', { name: 'No, count it' })).toBeFocused()
  await expect(page.locator('.decide li.card')).toContainText(figure('Everyday balance', '$1,000.00', '$968.00'))
  await page.getByRole('radio', { name: "Yes, so don't count it again" }).check()
  await expect(page.locator('.decide li.card')).toContainText(figure('Everyday balance', '$1,000.00', '$980.00'))
  await button(page, /^Approve/).click()
  await expect(said(page, 'Saved')).toBeVisible()
  expect((await w.load()).txns.map((t) => [t.merchant, t.counted]).toSorted()).toEqual([['Book Nook', true], ['Corner Cafe', false]])
})

test('shows what something is now beside what is suggested, even when it changed since', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  const [id] = await addTxns(w.db, [{ accountId: w.accounts.Everyday!, date: w.today, amount: -usd(10), description: 'Shop', merchant: 'Shop', confirmed: true, splits: [{ jobId: null, amount: -usd(10) }] }], randomUUID())
  await ai.suggest('sorting', [{ type: 'give_jobs', transaction_id: id, splits: [{ job_id: w.jobs.Dining!, amount: -usd(10) }] }])
  await ai.suggest('plan', [{ type: 'change_job', job_id: w.jobs.Rent!, fields: ['target'], target: usd(500) }])
  await updateJob(w.db, w.jobs.Rent!, { target: usd(450) }, { today: w.today })
  await open(page)
  await expect(card(page, 'Job for Shop, $10')).toContainText(/JobWas No job yet\s*Now Dining/)
  const rent = card(page, 'Change the job "Rent"')
  await expect(rent).toContainText(/AmountWas \$450\s*Now \$500/)
  await updateJob(w.db, w.jobs.Rent!, { target: usd(480) }, { today: w.today })
  await rent.getByRole('button', { name: /^Approve/ }).click()
  await expect(rent.getByRole('alert')).toHaveText(CHANGED)
  await expect(rent).toContainText(/AmountWas \$480\s*Now \$500/)
  expect((await w.find('Rent')).target).toBe(usd(480))
})

test('a change made elsewhere shows the new figures in place of saving', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  await ai.suggest('plan', [move(w.jobs.Rent!, 250)])
  await open(page)
  const it = card(page, 'Move $250 to Rent')
  await expect(it).toContainText(figure('Free money', '$950.00', '$700.00'))
  await w.spend(null, usd(100))
  await button(page, /^Approve/).click()
  await expect(it.getByRole('alert')).toHaveText(CHANGED)
  await expect(it).toContainText(figure('Free money', '$850.00', '$600.00'))
  await expect(page.getByRole('heading', { name: 'Move $250 to Rent' })).toBeFocused()
  expect(await w.holds('Rent')).toBe(0)
  await button(page, /^Approve/).click()
  await expect(said(page, 'Saved')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(await w.holds('Rent')).toBe(usd(250))
})

test('new card charges after a promise to pay was shown stop it', async ({ page, backend, person }) => {
  const w = new World({ backend, person })
  await w.account('Everyday', 'checking', usd(1000))
  await w.account('Visa', 'card', -usd(540), usd(500))
  await w.ready()
  const ai = await helper({ backend, person })
  await ai.suggest('promise', [{ type: 'promise', kind: 'pay_debt', account_id: w.accounts.Visa!, amount: usd(100) }])
  await open(page)
  const it = card(page, 'Promise: $100 to Visa')
  await expect(it).toContainText('To pay in all, with new charges$140')
  await w.spend(null, usd(25), 'Visa')
  await button(page, /^Approve/).click()
  await expect(it.getByRole('alert')).toHaveText(CHANGED)
  await expect(it).toContainText('To pay in all, with new charges$165')
  await button(page, /^Approve/).click()
  await expect(said(page, 'Saved: Promise: $100 to Visa.')).toBeVisible()
})

test('a lost answer ends with what really happened', async ({ page, backend, person, network }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  await ai.suggest('purchases', [buy(w, 12)])
  await open(page)
  network.fail('POST', '/approve_suggestion', 'lost')
  await button(page, /^Approve/).click()
  await expect(said(page, 'Saved')).toBeVisible()
  await page.reload()
  await expect(page.getByText('Nothing is waiting for you.')).toBeVisible()
  expect((await w.load()).txns).toHaveLength(1)
})

test('one that never arrived is still there, and can be approved again', async ({ page, backend, person, network }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  await ai.suggest('purchases', [buy(w, 12)])
  await open(page)
  network.fail('POST', '/approve_suggestion', 'late')
  await button(page, /^Approve/).click()
  await expect(page.getByRole('alert')).toHaveText(NO_ANSWER)
  // The first press arrives after all, before the second, which has another amount.
  await network.deliverLate()
  await button(page, /^Change it/).click()
  await page.getByLabel('Amount', { exact: true }).fill('9')
  await button(page, 'Use these changes').click()
  await button(page, 'Approve: Purchase: Corner Cafe, $9').click()
  await expect(page.getByRole('alert')).toHaveText(ALREADY)
  await expect(page.getByRole('main')).not.toContainText(/\$9|Saved/)
  expect((await w.load()).txns.map((t) => t.amount)).toEqual([-usd(12)])
  await page.getByRole('link', { name: 'See what was saved' }).click()
  await expect(page.getByRole('main')).toContainText('$12')
})

test('one that arrives after all is not said to be unsaved once the page looks again', async ({ page, backend, person, network }) => {
  const w = await world({ backend, person })
  await (await helper({ backend, person })).suggest('purchases', [buy(w, 12)])
  await open(page)
  network.fail('POST', '/approve_suggestion', 'late')
  await button(page, /^Approve/).click()
  await expect(page.getByRole('alert')).toHaveText(NO_ANSWER)
  await network.deliverLate()
  await page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.getByText('Nothing is waiting for you.')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveText(ALREADY)
  await expect(page.getByRole('link', { name: 'See what was saved' })).toBeVisible()
})

test('declining that got no answer says so, and goes quiet once it turns out to have arrived', async ({ page, backend, person, network }) => {
  const w = await world({ backend, person })
  await (await helper({ backend, person })).suggest('purchases', [buy(w, 12)])
  await open(page)
  network.fail('POST', '/decline_suggestion', 'late')
  await button(page, /^Decline/).click()
  await expect(page.getByRole('alert')).toHaveText("We got no answer, and it isn't declined so far. Look again before trying again.")
  await network.deliverLate()
  await page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.getByText('Nothing is waiting for you.')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

for (const when of ['before', 'after'] as const) {
  test(`a press that is never sent does not say that nothing was saved, when an earlier one arrives ${when} it`, async ({ page, backend, person, network }) => {
    test.setTimeout(60_000)
    const w = await world({ backend, person })
    await (await helper({ backend, person })).suggest('purchases', [buy(w, 12)])
    await open(page)
    network.fail('POST', '/approve_suggestion', 'late')
    await button(page, /^Approve/).click()
    await expect(page.getByRole('alert')).toHaveText(NO_ANSWER)
    if (when === 'before') await network.deliverLate()
    network.fail('POST', '/ledger_mark', 'refused')
    await button(page, /^Approve/).click()
    if (when === 'after') {
      await expect(button(page, /^Approve/)).toBeDisabled()
      await expect(button(page, /^Approve/)).toBeEnabled({ timeout: 30_000 })
      await expect(page.getByRole('alert')).toHaveText(NO_ANSWER)
      await network.deliverLate()
      await page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')))
    }
    await expect(page.getByText('Nothing is waiting for you.')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole('alert')).toHaveText(ALREADY)
    expect((await w.load()).txns.map((t) => t.amount)).toEqual([-usd(12)])
  })
}

for (const how of ['another screen', 'a reload'] as const) {
  test(`nor does it after ${how} in between`, async ({ page, backend, person, network }) => {
    test.setTimeout(60_000)
    const w = await world({ backend, person })
    const id = await (await helper({ backend, person })).suggest('purchases', [buy(w, 12)])
    await open(page)
    network.fail('POST', '/approve_suggestion', 'late')
    await button(page, /^Approve/).click()
    await expect(page.getByRole('alert')).toHaveText(NO_ANSWER)
    if (how === 'a reload') await page.reload()
    else {
      await page.getByRole('link', { name: 'Home' }).first().click()
      await page.getByRole('link', { name: /has (a|\d+) suggestions?/ }).click()
    }
    await expect(button(page, /^Approve/)).toBeEnabled()
    await expect(page.getByRole('alert')).toHaveCount(0)
    network.fail('POST', '/ledger_mark', 'refused')
    await button(page, /^Approve/).click()
    await expect(page.getByRole('alert')).toHaveText(NO_ANSWER, { timeout: 30_000 })
    await network.deliverLate()
    await page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')))
    await expect(page.getByRole('alert')).toHaveText(ALREADY)
    expect((await w.load()).txns.map((t) => t.amount)).toEqual([-usd(12)])

    // Only until they sign out.
    const kept = () => page.evaluate(() => JSON.stringify({ ...sessionStorage }))
    expect(await kept()).toContain(id)
    await page.goto('/settings')
    await button(page, 'Sign out').click()
    await expect(button(page, 'Continue with Google')).toBeVisible()
    expect(await kept()).not.toContain(id)
  })
}

test('"Approve all" does not say it either', async ({ page, backend, person, network }) => {
  test.setTimeout(60_000)
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  for (const dollars of [12, 13]) await ai.suggest('purchases', [buy(w, dollars)], 'June')
  await open(page)
  network.fail('POST', '/approve_suggestion', 'late')
  await button(page, 'Approve all 2').click()
  await expect(page.getByRole('alert')).toHaveText(NO_ANSWER)
  network.fail('POST', '/ledger_mark', 'refused')
  await button(page, 'Approve all 2').click()
  await expect(button(page, 'Approve all 2')).toBeDisabled()
  await expect(button(page, 'Approve all 2')).toBeEnabled({ timeout: 30_000 })
  await expect(page.getByRole('alert')).toHaveText(NO_ANSWER)
  await network.deliverLate()
  await page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.getByRole('alert')).toContainText(ALREADY)
  expect((await w.load()).txns).toHaveLength(1)
})

test('nothing sent is said to be nothing saved', async ({ page, backend, person, network }) => {
  test.setTimeout(60_000)
  const w = await world({ backend, person })
  await (await helper({ backend, person })).suggest('purchases', [buy(w, 12)])
  await open(page)
  network.fail('POST', '/ledger_mark', 'refused')
  await button(page, /^Approve/).click()
  await expect(page.getByRole('alert')).toContainText('Nothing was saved.', { timeout: 30_000 })
  expect((await w.load()).txns).toEqual([])
})

test('while one is being changed the others wait for it, and say why', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  await plan(await helper({ backend, person }), w)
  await open(page)
  const others = page.locator('.decide li.card').getByRole('button', { name: /^Change it/ })
  await others.first().click()
  await expect(others).toHaveCount(2)
  for (const one of await others.all()) {
    await expect(one).toBeDisabled()
    await expect(one).toHaveAccessibleDescription("Finish the one you're changing first.")
  }
  await expect(button(page, 'Approve all 3')).toHaveAccessibleDescription("Finish the one you're changing first.")
  expect([...(await faults(page)), ...(await faint(page))]).toEqual([])
  await button(page, 'Cancel').click()
  await expect(others).toHaveCount(3)
  for (const one of await others.all()) await expect(one).toBeEnabled()
  await expect(page.getByText('Finish the one')).toHaveCount(0)
})

test('a second press with other amounts, whose answer is lost, is not taken for the first', async ({ page, backend, person, network }) => {
  const w = await world({ backend, person })
  await (await helper({ backend, person })).suggest('purchases', [buy(w, 12)])
  await open(page)
  network.fail('POST', '/approve_suggestion', 'late')
  await button(page, /^Approve/).click()
  await expect(page.getByRole('alert')).toHaveText(NO_ANSWER)
  await button(page, /^Change it/).click()
  await page.getByLabel('Amount', { exact: true }).fill('9')
  await button(page, 'Use these changes').click()
  const release = network.hold('/approve_suggestion')
  const asked = page.waitForRequest((r) => r.url().endsWith('/approve_suggestion'))
  await button(page, /^Approve/).click()
  await asked
  await network.deliverLate()
  release('dropped')
  await expect(page.getByRole('alert')).toHaveText(ALREADY)
  expect((await w.load()).txns.map((t) => t.amount)).toEqual([-usd(12)])
})

test('says so when nothing can tell whether it was saved, and loads again', async ({ page, backend, person, network }) => {
  test.setTimeout(60_000)
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  await ai.suggest('purchases', [buy(w, 12)])
  await open(page)
  network.fail('POST', '/approve_suggestion', 'lost')
  network.fail('GET', '/ai_suggestions', 'refused', 2 * TRIES)
  await button(page, /^Approve/).click()
  await expect(page.getByRole('alert')).toHaveText("We couldn't check whether that was saved. Load again to see.", { timeout: 30_000 })
  // The first is the app's own, in its notice under the title that the money couldn't be loaded again.
  await expect(page.locator('.decide button:enabled')).toHaveText(['Try again', 'Load again'])
  await expect(notices(page).getByRole('button')).toHaveText(['Try again'])
  await button(page, 'Load again').click()
  await expect(page.getByText('Nothing is waiting for you.')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect((await w.load()).txns).toHaveLength(1)
})

test('one already approved on another device is not declined, and one taken back is not approved', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  const [mine, theirs] = [await ai.suggest('purchases', [buy(w, 12)]), await ai.suggest('plan', [move(w.jobs.Rent!, 100)])]
  await open(page)
  await backend.db.owner("update ai_suggestions set state = 'approved' where id = $1", [mine])
  await backend.db.owner("update ai_suggestions set state = 'withdrawn', content = null where id = $1", [theirs])
  await button(page, /^Decline: Purchase/).click()
  await expect(page.getByRole('alert')).toHaveText("That was already approved, so it couldn't be declined.")
  await expect(page.getByText('Nothing is waiting for you.')).toBeVisible()
  expect((await w.load()).assignments).toHaveLength(1)
})

test('the group shows what all of it does together', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  await plan(ai, w)
  await open(page)
  await expect(page.getByRole('region', { name: 'From Claude' })).toContainText('“Pay off the card by June”')
  await expect(page.locator('.decide h3')).toHaveText(['New job: Tires', 'Move $250 to Rent', 'Move $150 to Tires', 'All 3 together'])
  await expect(card(page, 'Move $150 to Tires')).toContainText('Approve the new job "Tires" first.')
  await expect(card(page, 'Move $150 to Tires')).toContainText(figure('Free money', '$950.00', '$800.00'))
  await expect(card(page, 'Move $150 to Tires').getByRole('button', { name: /^Approve/ })).toHaveCount(0)
  await expect(together(page, 3)).toContainText(figure('Free money', '$950.00', '$550.00'))
})

test("one that can't be approved by itself stops all of them, and it says so", async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  await ai.suggest('plan', [move(w.jobs.Rent!, 2000)], 'Plan')
  await ai.suggest('plan', [move(w.jobs.Dining!, 1)], 'Plan')
  await open(page)
  await expect(together(page, 2)).toContainText("They can't be approved all at once until each one by itself can be.")
  await expect(button(page, 'Approve all 2')).toBeDisabled()
})

test('two that are too much together say so, and one by itself has nothing for all', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  await ai.suggest('plan', [move(w.jobs.Rent!, 700)], 'Plan')
  await ai.suggest('plan', [move(w.jobs.Dining!, 600)], 'Plan')
  await ai.suggest('plan', [move(w.jobs.Rent!, 1)])
  await open(page)
  await expect(button(page, /^Approve: Move/)).toHaveCount(3)
  await expect(together(page, 2)).toContainText("Together these don't fit. Move $600 to Dining: There is only $250 to move.")
  await expect(button(page, 'Approve all 2')).toBeDisabled()
  await expect(page.getByRole('heading', { name: /together$/ })).toHaveCount(1)
  await button(page, 'Decline all 2').click()
  const ask = page.getByRole('region', { name: 'Decline all 2?' })
  await expect(ask.getByRole('heading')).toBeFocused()
  await ask.getByRole('button', { name: 'Keep them' }).click()
  await expect(ask).toHaveCount(0)
  await expect(button(page, 'Decline all 2')).toBeFocused()
  await expect(page.locator('.decide li.card')).toHaveCount(3)
  await button(page, 'Decline all 2').click()
  await ask.getByRole('button', { name: 'Decline all 2' }).click()
  await expect(said(page, 'All 2 declined.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Move $1 to Rent' })).toBeFocused()
  await expect(page.getByRole('button', { name: / all / })).toHaveCount(0)
})

test('the money for a new job waits for the job, and "Approve all" does them in the right order', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  const tires = await plan(ai, w)
  await open(page)
  await button(page, 'Approve all 3').click()
  await expect(said(page, 'All 3 saved.')).toBeVisible()
  await expect(heading(page, TITLE)).toBeFocused()
  w.jobs.Tires = tires
  expect([await w.holds('Tires'), await w.holds('Rent'), await w.free()]).toEqual([usd(150), usd(250), usd(550)])
})

test('a new job declined first leaves its money with nowhere to go, in plain words', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  await plan(await helper({ backend, person }), w)
  await open(page)
  await button(page, 'Decline: New job: Tires').click()
  await expect(page.getByText('That job is gone. Choose another.')).toBeVisible()
  await button(page, /^Change it: Move \$150/).click()
  await page.getByLabel('To', { exact: true }).selectOption({ label: 'Dining ($50)' })
  await button(page, 'Use these changes').click()
  await expect(button(page, 'Approve: Move $150 to Dining')).toBeVisible()
  await expect(together(page, 2)).toContainText(figure('Free money', '$950.00', '$550.00'))
})

/** Presses "Approve all 3", and does `last` to the third once the second was answered. The third is only sent after everything is loaded again. */
async function throughTwo(page: Page, last: () => void) {
  let answers = 0
  const two = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/approve_suggestion') && ++answers === 2)
  await button(page, 'Approve all 3').click()
  await two
  last()
}

test("when one of them can't be saved, it says which were", async ({ page, backend, person, network }) => {
  const w = await world({ backend, person })
  await plan(await helper({ backend, person }), w)
  await open(page)
  await throughTwo(page, () => network.fail('POST', '/approve_suggestion', 'refused'))
  await expect(page.getByRole('alert')).toHaveText("2 of 3 saved. The rest are still here. We got no answer about the next one, and it isn't saved so far. Look again before trying again.")
  await expect(page.locator('.decide h3')).toHaveText(['Move $150 to Tires'])
  await expect(page.getByRole('heading', { name: 'Move $150 to Tires' })).toBeFocused()
  expect(await w.free()).toBe(usd(700))
  await button(page, /^Approve/).click()
  await expect(said(page, 'Saved')).toBeVisible()
  expect(await w.free()).toBe(usd(550))
})

test('when the answer to the last of three is lost, all three are counted as saved', async ({ page, backend, person, network }) => {
  const w = await world({ backend, person })
  await plan(await helper({ backend, person }), w)
  await open(page)
  await throughTwo(page, () => network.fail('POST', '/approve_suggestion', 'lost'))
  await expect(said(page, 'All 3 saved.')).toBeVisible()
  expect(await w.free()).toBe(usd(550))
})

test('"Approve all" stops when something else changed meanwhile', async ({ page, backend, person, network }) => {
  const w = await world({ backend, person })
  await plan(await helper({ backend, person }), w)
  await open(page)
  const release = network.hold('/approve_suggestion')
  const asked = page.waitForRequest((r) => r.url().endsWith('/approve_suggestion'))
  await button(page, 'Approve all 3').click()
  await asked
  // The first is checked against the ledger, which this changes, so not even that one is saved.
  await w.spend(null, usd(10))
  release('sent')
  await expect(together(page, 3).getByRole('alert')).toHaveText(CHANGED)
  await expect(together(page, 3)).toContainText(figure('Free money', '$940.00', '$540.00'))
  expect((await w.load()).jobs.map((j) => j.name)).not.toContain('Tires')
})

test('a change to a job that is only suggested shows all of it, alone and together', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  const tires = await ai.suggest('plan', [{ type: 'add_job', name: 'Tires', kind: 'goal', target: usd(600) }], 'Plan')
  await ai.suggest('plan', [{ type: 'change_job', job_id: tires, fields: ['name', 'target'], name: 'Boat', target: usd(9000) }], 'Plan')
  await open(page)
  const it = card(page, 'Change the job "Tires"')
  await expect(it).toContainText(/NameWas Tires\s*Now Boat/)
  await expect(it).toContainText(/AmountWas \$600\s*Now \$9,000/)
  await expect(it.getByRole('button', { name: /^Approve/ })).toHaveCount(0)
  await button(page, 'Approve all 2').click()
  await expect(said(page, 'All 2 saved.')).toBeVisible()
  expect((await w.load()).jobs.find((j) => j.name === 'Boat')).toMatchObject({ target: usd(9000) })
})

test('a change to a job that waits for approval says to approve that first', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  const tires = await ai.suggest('plan', [{ type: 'add_job', name: 'Tires', kind: 'goal', target: usd(600) }], 'Plan')
  await ai.suggest('plan', [{ type: 'change_job', job_id: tires, fields: ['target'], target: usd(700) }], 'Plan')
  await open(page)
  const it = card(page, 'Change the job "Tires"')
  await it.getByRole('button', { name: /^Change it/ }).click()
  await expect(it).toContainText('The new job "Tires" has to be approved first. Then you can change this.')
  await expect(it).not.toContainText(/has gone|decline it/)
  await button(page, 'Cancel').click()
  await button(page, 'Approve: New job: Tires').click()
  await expect(said(page, 'Saved: New job: Tires.')).toBeVisible()
  await it.getByRole('button', { name: /^Change it/ }).click()
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Tires')
  expect((await w.load()).jobs).toHaveLength(3)
})

test('what approving does to the figures is a table of now and after', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  await ai.suggest('purchases', [buy(w, 62.5)])
  await ai.suggest('purchases', [buy(w, 1), buy(w, 2, 'Bakery')])
  await open(page)
  const one = card(page, 'Purchase: Corner Cafe, $62.50').getByRole('table', { name: 'If you approve' })
  await expect(one.getByRole('columnheader')).toHaveText(['If you approve', 'Now', 'After'])
  await expect(one).toContainText(figure('Dining holds', '$50.00', '\u2212$12.50'))
  await expect(card(page, '2 purchases').getByRole('table', { name: 'Altogether' })).toContainText(figure('Everyday balance', '$1,000.00', '$997.00'))
})

test('"Decline all" waits too while a form is open in another piece of work, and says why', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  await ai.suggest('purchases', [buy(w, 1)], 'June')
  await ai.suggest('purchases', [buy(w, 2, 'Bakery')], 'June')
  await ai.suggest('purchases', [buy(w, 3, 'Book Nook')])
  await open(page)
  await button(page, /^Change it: .*Book Nook/).click()
  const decline = button(page, 'Decline all 2')
  await expect(decline).toBeDisabled()
  await expect(decline).toHaveAccessibleDescription("Finish the one you're changing first.")
  await expect(together(page, 2).getByText("Finish the one you're changing first.")).toBeVisible()
  // Approving them needs no question, so it still works.
  await expect(button(page, 'Approve all 2')).toBeEnabled()
  expect(await faults(page)).toEqual([])
  await button(page, 'Cancel').click()
  await expect(together(page, 2).getByText('Finish the one')).toHaveCount(0)
  await decline.click()
  await expect(page.getByRole('region', { name: 'Decline all 2?' })).toBeVisible()
})

test('only the first open group has a filled button, and a form or question takes its place', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  await ai.suggest('purchases', [buy(w, 1)], 'June')
  await ai.suggest('purchases', [buy(w, 2, 'Bakery')], 'June')
  await ai.suggest('purchases', [buy(w, 3, 'Book Nook')])
  await open(page)
  await expect(filled(page)).toHaveText(['Approve all 2'])
  await button(page, /^Change it: .*Book Nook/).click()
  await expect(filled(page)).toHaveText(['Use these changes'])
  await button(page, 'Cancel').click()
  await button(page, 'Decline all 2').click()
  await expect(page.getByRole('region', { name: 'Decline all 2?' })).toHaveClass(/inset/)
  await expect(filled(page)).toHaveText(['Decline all 2'])
  // Opening a form ends the question, which doesn't come back after it.
  await button(page, /^Change it: .*Book Nook/).click()
  await expect(page.getByRole('region', { name: 'Decline all 2?' })).toHaveCount(0)
  await button(page, 'Cancel').click()
  await expect(filled(page)).toHaveText(['Approve all 2'])
  await button(page, 'Approve: Purchase: Corner Cafe, $1').click()
  await expect(filled(page)).toHaveText(['Approve'])
  await expect(filled(page)).toHaveAccessibleName('Approve: Purchase: Bakery, $2')
})

test('the page is one narrow column until a piece of work has several, and then stays wide', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  const width = async () => Math.round((await page.locator('.decide').boundingBox())!.width)
  await page.setViewportSize({ width: 1280, height: 844 })
  await ai.suggest('purchases', [buy(w, 1)])
  await open(page)
  await expect(card(page, 'Purchase: Corner Cafe, $1')).toBeVisible()
  expect(await width()).toBe(720)
  await ai.suggest('purchases', [buy(w, 2, 'Bakery')], 'June')
  await ai.suggest('purchases', [buy(w, 3, 'Book Nook')], 'June')
  await page.reload()
  await expect(together(page, 2)).toBeVisible()
  expect(await width()).toBe(1200)
  await button(page, 'Approve: Purchase: Bakery, $2').click()
  await expect(together(page, 2)).toHaveCount(0)
  expect(await width()).toBe(1200)
})

test('on a desktop "All together" stays in view beside its own group only', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  for (const [i, shop] of ['Alder', 'Birch', 'Cedar', 'Dogwood', 'Elm', 'Fir'].entries()) await ai.suggest('purchases', [buy(w, i + 1, shop)], 'June')
  for (const [i, shop] of ['Hazel', 'Ivy', 'Juniper', 'Larch', 'Maple'].entries()) await ai.suggest('purchases', [buy(w, i + 1, shop)], 'July')
  await page.setViewportSize({ width: 1280, height: 720 })
  await open(page)
  const [last, panel] = [card(page, 'Purchase: Elm, $5'), together(page, 6)]
  await last.evaluate((e) => e.scrollIntoView({ block: 'start' }))
  await expect(panel).toBeInViewport({ ratio: 1 })
  // The bar at the top stays in view too, and must not cover it.
  const bar = (await page.getByRole('navigation', { name: 'Main' }).boundingBox())!
  expect((await panel.boundingBox())!.y).toBeGreaterThanOrEqual(bar.y + bar.height)
  expect((await panel.boundingBox())!.x).toBeGreaterThan((await last.boundingBox())!.x + (await last.boundingBox())!.width)
  await card(page, 'Purchase: Larch, $4').evaluate((e) => e.scrollIntoView({ block: 'start' }))
  await expect(panel).not.toBeInViewport()
  await expect(together(page, 5)).toBeInViewport({ ratio: 1 })
  await page.setViewportSize({ width: 390, height: 844 })
  expect((await panel.boundingBox())!.y).toBeGreaterThan((await card(page, 'Purchase: Fir, $6').boundingBox())!.y)
})

for (const text of [16, 32]) {
  test(`fits every width with text of ${text}px`, async ({ page, backend, person }) => {
    const w = await world({ backend, person })
    await plan(await helper({ backend, person }), w)
    const browser = await page.context().newCDPSession(page)
    await browser.send('Page.setFontSizes', { fontSizes: { standard: text } })
    await open(page)
    for (const width of [320, 390, 900, 1280]) {
      await page.setViewportSize({ width, height: 844 })
      expect(await faults(page), `${width}`).toEqual([])
    }
  })
}

test('one of them decided elsewhere is not said to be still here', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  const ids: string[] = []
  for (const dollars of [12, 13, 14]) ids.push(await ai.suggest('purchases', [buy(w, dollars)], 'June'))
  await open(page)
  await declineSuggestion(w.db, ids[1]!)
  await button(page, 'Approve all 3').click()
  await expect(page.getByRole('alert')).toHaveText('1 of 3 saved. The next one was already decided, here or on another device. The rest are still here.')
  await expect(page.locator('.decide li.card')).toHaveCount(1)
})

test('nothing is said to be still here when the rest were declined elsewhere', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  const ids: string[] = []
  for (const dollars of [12, 13, 14]) ids.push(await ai.suggest('purchases', [buy(w, dollars)], 'June'))
  await open(page)
  for (const id of ids.slice(1)) await declineSuggestion(w.db, id)
  await button(page, 'Approve all 3').click()
  await expect(page.getByRole('alert')).toHaveText('1 of 3 saved. The next one was already decided, here or on another device.')
  await expect(page.getByText('Nothing is waiting for you.')).toBeVisible()
})

test("changing a job drops a suggested date that its kind can't have", async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  await (await helper({ backend, person })).suggest('plan', [{ type: 'change_job', job_id: w.jobs.Dining!, fields: ['target', 'due_date'], target: usd(60), due_date: '2027-06-01' }])
  await open(page)
  const it = card(page, 'Change the job "Dining"')
  await expect(it).toContainText("That doesn't fit this kind of job.")
  await it.getByRole('button', { name: /^Change it/ }).click()
  await page.getByLabel('How much a month?').fill('70')
  await button(page, 'Use these changes').click()
  await expect(it).not.toContainText(/doesn't fit|Due/)
  await it.getByRole('button', { name: /^Approve/ }).click()
  await expect(said(page, 'Saved')).toBeVisible()
  expect(await w.find('Dining')).toMatchObject({ target: usd(70), dueDate: null })
})

test('a part that is closed again shows what was typed, and keeps it when it is left out for a while', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  await (await helper({ backend, person })).suggest('purchases', [buy(w, 12), buy(w, 7, 'Bakery')])
  await open(page)
  await button(page, /^Change it/).click()
  const bakery = page.locator('.edit-parts li').nth(1)
  await button(page, 'Change Purchase: Bakery, $7').click()
  await page.getByLabel('Amount', { exact: true }).fill('9')
  await page.getByLabel('Which job is it for?').selectOption({ label: 'Rent ($0)' })
  await button(page, /^Close/).click()
  await expect(bakery.getByRole('heading')).toHaveText('Purchase: Bakery, $9')
  await expect(bakery).toContainText('Job: Rent')
  await bakery.getByRole('checkbox').check()
  await button(page, 'Use these changes').click()
  await button(page, /^Change it/).click()
  await bakery.getByRole('checkbox').uncheck()
  await expect(bakery).toContainText('Job: Rent')
  await button(page, 'Use these changes').click()
  await button(page, 'Approve: 2 purchases').click()
  await expect(said(page, 'Saved: 2 purchases.')).toBeVisible()
  expect([await w.holds('Dining'), (await w.load()).txns.map((t) => t.amount).toSorted()]).toEqual([usd(38), [-usd(12), -usd(9)].toSorted()])
})

test('a closed part that needs correcting since says so, and opens when the changes are used', async ({ page, backend, person, network }) => {
  const w = await world({ backend, person })
  const trip = await w.job('Trip', 'goal')
  await (await helper({ backend, person })).suggest('purchases', [buy(w, 12), buy(w, 7, 'Bakery')])
  await open(page)
  await button(page, /^Change it/).click()
  const bakery = page.locator('.edit-parts li').nth(1)
  await button(page, 'Change Purchase: Bakery, $7').click()
  await page.getByLabel('Which job is it for?').selectOption({ label: 'Trip ($0)' })
  await button(page, /^Close/).click()
  await backend.db.owner('delete from jobs where id = $1', [trip])
  // Coming back online loads everything again.
  await network.setOffline(true)
  await network.setOffline(false)
  await expect(bakery).toContainText('What you typed here needs correcting.')
  await expect(bakery).not.toContainText('Job: Dining')
  await button(page, 'Use these changes').click()
  await expect(page.getByLabel('Which job is it for?')).toHaveAttribute('aria-invalid', 'true')
})

test('due dates in different years never look the same', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  const dates = [-12, 1, 13].map((months) => addMonths(w.today, months))
  for (const [i, due_date] of dates.entries()) await ai.suggest('plan', [{ type: 'add_job', name: `Trip ${i}`, kind: 'goal', due_date }], 'Plan')
  await open(page)
  for (const [i, date] of dates.entries()) await expect(card(page, `New job: Trip ${i}`)).toContainText(`Due${formatDueDay(date, w.today)}`)
  await expect(card(page, 'New job: Trip 0')).toContainText(dates[0]!.slice(0, 4))
  await expect(card(page, 'New job: Trip 2')).toContainText(dates[2]!.slice(0, 4))
})

test('a promise in a group shows all that must be paid once the rest is saved', async ({ page, backend, person }) => {
  const w = new World({ backend, person })
  await w.account('Everyday', 'checking', usd(1000))
  await w.account('Visa', 'card', -usd(540), usd(500))
  await w.ready()
  const ai = await helper({ backend, person })
  await ai.suggest('purchases', [buy(w, 25, 'Shop', { account_id: w.accounts.Visa!, job_id: null })], 'Plan')
  await ai.suggest('promise', [{ type: 'promise', kind: 'pay_debt', account_id: w.accounts.Visa!, amount: usd(100) }], 'Plan')
  await open(page)
  await expect(card(page, 'Promise: $100 to Visa')).toContainText('To pay in all, with new charges$140')
  await expect(together(page, 2)).toContainText('To pay in all, with new charges$165')
  await button(page, 'Approve all 2').click()
  await expect(said(page, 'All 2 saved.')).toBeVisible()
  expect((await backend.db.owner('select pay_told from promises where user_id = $1', [person.sub])).map((r) => Number(r.pay_told))).toEqual([usd(165)])
})

test('a promise in its own words and a long name are there in full', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  const words = `Call the bank ${'and ask again '.repeat(30)}about the fee`
  const name = `${'Winter '.repeat(13)}tires`
  const description = `${'Corner Cafe by the '.repeat(9)}river`
  await ai.suggest('promise', [{ type: 'promise', kind: 'own_words', text: words }])
  await ai.suggest('plan', [{ type: 'add_job', name, kind: 'goal' }])
  await ai.suggest('purchases', [buy(w, 12, description)])
  await open(page)
  await expect(card(page, 'Promise for this week')).toContainText(`“${words}”`)
  await expect(page.getByRole('heading', { name: `New job: ${name}` })).toBeVisible()
  await expect(page.locator('.decide li.card').last()).toContainText(description)
})

test('several purchases are a line each, with what is wrong below', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  await (await helper({ backend, person })).suggest('purchases', [buy(w, 12), buy(w, 20, 'Book Nook', { job_id: randomUUID() })])
  await open(page)
  const line = (text: string) => page.locator('.decide .change', { has: page.getByRole('heading', { name: text }) })
  await expect(line('Purchase: Corner Cafe, $12').locator('p')).toHaveText([/^Date: .+ · Account: Everyday · Job: Dining$/])
  await expect(line('Purchase: Book Nook, $20').locator('p')).toHaveText([/Job: A removed job$/, 'That job is gone. Choose another.'])

  await button(page, /^Change it/).click()
  await button(page, 'Change Purchase: Book Nook, $20').click()
  const job = page.getByLabel('Which job is it for?')
  await expect(job.locator('option:checked')).toHaveText('Choose a job')
  await button(page, 'Use these changes').click()
  await expect(job).toBeFocused()
  await expect(job).toHaveAttribute('aria-invalid', 'true')
  await job.selectOption({ label: 'Dining ($50)' })
  await button(page, 'Use these changes').click()
  await expect(button(page, 'Approve: 2 purchases')).toBeVisible()
})

test('what goes while it is being changed says so', async ({ page, backend, person, network }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  const [id] = await addTxns(w.db, [{ accountId: w.accounts.Everyday!, date: w.today, amount: -usd(10), description: 'Shop', merchant: 'Shop', confirmed: true, splits: [{ jobId: null, amount: -usd(10) }] }], randomUUID())
  await ai.suggest('sorting', [{ type: 'give_jobs', transaction_id: id, splits: [{ job_id: w.jobs.Dining!, amount: -usd(10) }] }])
  await open(page)
  await button(page, /^Change it/).click()
  await page.getByLabel('Which job is it for?').selectOption({ label: 'Rent ($0)' })
  await deleteTxn(w.db, (await w.load()).txns[0]!)
  // Coming back online loads everything again.
  await network.setOffline(true)
  await network.setOffline(false)
  await expect(page.getByText('What this is about has gone')).toBeVisible()
  await expect(page.getByLabel('Who did you pay?')).toHaveCount(0)
  await button(page, 'Use these changes').click()
  await expect(button(page, 'Use these changes')).toBeVisible()
})

test('a lost answer to declining has its own words', async ({ page, backend, person, network }) => {
  test.setTimeout(60_000)
  const w = await world({ backend, person })
  await (await helper({ backend, person })).suggest('purchases', [buy(w, 12)])
  await open(page)
  network.fail('POST', '/decline_suggestion', 'lost')
  network.fail('GET', '/ai_suggestions', 'refused', 2 * TRIES)
  await button(page, /^Decline/).click()
  await expect(page.getByRole('alert')).toHaveText("We couldn't check whether that was declined. Load again to see.", { timeout: 30_000 })
})

test("one that can't be read can only be declined, and the others still work", async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  const odd = await ai.suggest('plan', [move(w.jobs.Rent!, 5)], 'Plan')
  await ai.suggest('plan', [move(w.jobs.Rent!, 100)], 'Plan')
  await backend.db.owner(`update ai_suggestions set content = '[{"type":"later"}]' where id = $1`, [odd])
  await open(page)
  const it = card(page, "This version of the app can't show this one.")
  await expect(it.getByRole('button')).toHaveText(['Decline'])
  await expect(button(page, 'Approve all 2')).toBeDisabled()
  await button(page, 'Approve: Move $100 to Rent').click()
  await expect(said(page, 'Saved: Move $100 to Rent.')).toBeVisible()
  await it.getByRole('button').click()
  await expect(said(page, 'Declined.')).toBeVisible()
  await expect(page.getByText('Nothing is waiting for you.')).toBeVisible()
})

test('two changes to one job in one suggestion can only be declined', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const id = await (await helper({ backend, person })).suggest('plan', [{ type: 'change_job', job_id: w.jobs.Rent!, fields: ['target'], target: usd(500) }])
  // The database takes no such suggestion, so this is put there.
  await backend.db.owner('update ai_suggestions set content = content || content where id = $1', [id])
  await open(page)
  await expect(card(page, "This version of the app can't show this one.").getByRole('button')).toHaveText(['Decline'])
})

test('offline it can be read and not decided', async ({ page, backend, person, network }) => {
  const w = await world({ backend, person })
  await plan(await helper({ backend, person }), w)
  await open(page)
  await network.setOffline(true)
  await expect(notices(page)).toContainText("You're offline")
  await expect(page.getByRole('heading', { name: 'New job: Tires' })).toBeVisible()
  await expect(page.locator('.decide button').first()).toBeVisible()
  await expect(page.locator('.decide button:enabled')).toHaveCount(0)
})

test('can be done with the keyboard alone', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  await ai.suggest('purchases', [buy(w, 12)])
  await ai.suggest('plan', [move(w.jobs.Rent!, 100)])
  await open(page)
  const tabTo = async (name: RegExp) => {
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab')
      if (await button(page, name).evaluate((e) => e === document.activeElement)) return
    }
    throw new Error(`Tab never reached ${name}`)
  }
  await tabTo(/^Change it: Purchase/)
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Who did you pay?')).toBeVisible()
  await page.getByLabel('Amount', { exact: true }).focus()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('15')
  await page.keyboard.press('Enter')
  await expect(button(page, /^Change it: Purchase/)).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Move $100 to Rent' })).toBeFocused()
  expect(await w.holds('Dining')).toBe(usd(35))
})

for (const colorScheme of ['light', 'dark'] as const) {
  test(`fits a screen 375 wide, whatever an AI calls things, in ${colorScheme}`, async ({ page, backend, person }) => {
    const w = await world({ backend, person })
    const long = 'Extraordinarily '.repeat(6).trim()
    const ai = await helper({ backend, person }, 'A'.repeat(80))
    await ai.suggest('plan', [{ type: 'add_job', name: long, kind: 'bill', target: usd(1_234_567.89), due_date: '2027-06-01', repeat: 'monthly' }], long, `${long} ${long}`)
    await ai.suggest('purchases', [buy(w, 1_234_567.89, long), buy(w, 1, 'x'.repeat(200)), buy(w, 2, 'Shop', { job_id: randomUUID() })], long)
    await page.setViewportSize({ width: 375, height: 720 })
    await page.emulateMedia({ colorScheme })
    await signIn(page)
    await expect(page.getByRole('link', { name: /(has|have) 2 suggestions/ })).toBeVisible()
    expect([...(await faults(page)), ...(await faint(page))]).toEqual([])
    await page.getByRole('link', { name: /(has|have) 2 suggestions/ }).click()
    await expect(page.getByText('Dining will be overspent')).toHaveCount(1)
    expect([...(await faults(page)), ...(await faint(page))]).toEqual([])
    await button(page, 'Change it: 3 purchases').click()
    await button(page, /^Change Purchase: Shop/).click()
    expect([...(await faults(page)), ...(await faint(page))]).toEqual([])
  })
}

test('opens at once with as much waiting as an AI can leave', async ({ page, backend, person }) => {
  test.setTimeout(90_000)
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  const rows = Array.from({ length: 2_000 }, (_, i) => ({ accountId: w.accounts.Everyday!, date: addDays(w.today, -(i % 50)), amount: -1, description: `Shop ${i}`, merchant: `Shop ${i}` }))
  await addTxns(w.db, rows, randomUUID())
  const id = await ai.suggest('purchases', Array.from({ length: 100 }, () => buy(w, 0.01, 'Shop')), 'Large')
  // 200 in one group, as if they had been sent one by one. Then the same in a group each.
  await backend.db.owner(
    `insert into ai_suggestions (user_id, client_id, client_name, group_id, group_title, kind, content, key, sent_hash)
     select user_id, client_id, client_name, group_id, group_title, kind, (select jsonb_agg(jsonb_strip_nulls(c)) from jsonb_array_elements(content) c), key || n, sent_hash
     from ai_suggestions, generate_series(2, 200) n where id = $1`, [id])
  /** From pressing the link until the first can be approved. */
  const showPage = () =>
    page.evaluate(async () => {
      const link = [...document.querySelectorAll('a')].find((a) => a.textContent.includes('has 200 suggestions'))!
      const start = performance.now()
      link.click()
      while (!document.querySelector('.decide li.card .actions .button')) await new Promise(requestAnimationFrame)
      return performance.now() - start
    })
  await signIn(page)
  const link = page.getByRole('link', { name: 'Claude has 200 suggestions' })
  await expect(link).toBeVisible(SLOW)
  const inOne = await showPage()
  await expect(page.locator('.decide li.card')).toHaveCount(5)
  // Every one that approving would save is there to see.
  await expect(page.locator('.decide li.card').first().getByRole('heading', { level: 4, name: /^Purchase/ })).toHaveCount(100)
  await expect(page.getByText('195 more suggestions from this piece of work.')).toBeVisible()
  await expect(button(page, 'Approve all 5')).toBeEnabled()
  await expect(button(page, 'Decline all 5')).toBeEnabled()

  await backend.db.owner('update ai_suggestions set group_id = gen_random_uuid() where user_id = $1', [person.sub])
  await page.goto('/')
  await expect(link).toBeVisible(SLOW)
  const inMany = await showPage()
  await expect(page.locator('.decide li.card')).toHaveCount(5)
  await expect(button(page, 'Look at 1 suggestion')).toHaveCount(195)
  console.log(`shown in ${Math.round(inOne)} and ${Math.round(inMany)} ms`)
  expect(Math.max(inOne, inMany)).toBeLessThan(2_000)
  await button(page, 'Look at 1 suggestion').first().click()
  await expect(page.locator('.decide li.card')).toHaveCount(6)
  await expect(page.locator('.decide li.card h3').last()).toBeFocused()
})

test('more suggestions than this device can keep never cost the money that can be read offline', async ({ page, backend, person, network }) => {
  test.setTimeout(90_000)
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  const id = await ai.suggest('purchases', Array.from({ length: 100 }, () => buy(w, 0.01, 'x'.repeat(200))))
  await backend.db.owner(
    `insert into ai_suggestions (user_id, client_id, client_name, group_id, group_title, kind, content, key, sent_hash)
     select user_id, client_id, client_name, group_id, group_title, kind, content, key || n, sent_hash from ai_suggestions, generate_series(2, 130) n where id = $1`, [id])
  await signIn(page)
  await expect(page.getByRole('link', { name: 'Claude has 130 suggestions' })).toBeVisible(SLOW)
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => {}))
  await page.reload()
  await expect(page.getByRole('link', { name: 'Claude has 130 suggestions' })).toBeVisible(SLOW)
  await network.setOffline(true)
  await page.reload()
  await expect(heading(page, '$950 has no job yet')).toBeVisible()
  const link = page.getByRole('link', { name: 'Suggestions from your AIs' })
  await expect(link).toContainText("They can't be shown offline.")
  await link.click()
  await expect(heading(page, TITLE)).toBeFocused()
  await expect(page.getByText("Suggestions can't be shown offline.")).toBeVisible()
  await expect(page.getByText('Nothing is waiting')).toHaveCount(0)
  await network.setOffline(false)
  await expect(page.locator('.decide li.card').first()).toBeVisible(SLOW)
})
