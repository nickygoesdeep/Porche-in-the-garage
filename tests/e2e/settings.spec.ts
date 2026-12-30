import { randomUUID } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { connectAgent, loadAgents, type Access } from '../../data/agents.js'
import { EXPORTED } from '../../data/exportRows.js'
import { summary } from '../../core/src/ledger.js'
import { loadLedger } from '../../data/loadLedger.js'
import { sendSuggestion } from '../../data/aiSuggestions.js'
import { loadConflicts, undoCall } from '../../data/undo.js'
import { addTxns, saveTransfer, updateJob, updateTxn } from '../../data/writes.js'
import { aiKey, approve, approved } from '../db/approved.js'
import type { Caller } from '../db/harness.js'
import { APP_NAME as APP } from '../../core/src/config.js'
import { setRowCap } from '../db/harness.js'
import { faint, faults, faultsAtEveryWidth, filled, panelWidths, setTextSize } from './faults.js'
import { SERVICE_KEY, type FakeClient } from './fakeBackend.js'
import { CLIENT_URL, expect, heading, notices, signIn, test, type Network } from './fixtures.js'
import { usd, World, type Where } from './world.js'

/** Reading is tried again by supabase-js itself, three more times, waiting longer each time. */
const TRIES = 4
const SLOW = { timeout: 15_000 }
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const ais = (page: Page) => page.getByRole('region', { name: 'Connected AIs' })
const row = (page: Page, name: string) => ais(page).getByRole('listitem').filter({ hasText: name })

async function world(where: Where): Promise<World> {
  const w = new World(where)
  await w.account('Everyday', 'checking', usd(3000))
  await w.job('Rent', 'bill', { target: usd(1400) }, usd(1000))
  await w.job('Dining', 'spending', {}, usd(200))
  await w.ready()
  return w
}
/** An AI this person said yes to before, here and with Supabase. */
async function connected({ backend, person }: Where, name: string, access: Access = 'suggest'): Promise<{ who: Caller; clientId: string }> {
  const client: FakeClient = { id: randomUUID(), name, backTo: `${CLIENT_URL}/cb` }
  await connectAgent(backend.db.client(person), { clientId: client.id, name, access })
  const id = backend.askToConnect(client)
  const { access_token } = await backend.sessionFor(person)
  const request = new Request(`https://backend.test/auth/v1/oauth/authorizations/${id}/consent`, {
    method: 'POST', body: '{"action":"approve"}', headers: { authorization: `Bearer ${access_token}` },
  })
  expect((await backend.handle(request)).status).toBe(200)
  return { who: { ...person, client_id: client.id }, clientId: client.id }
}
async function open(page: Page, path = '/settings') {
  await signIn(page)
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  await page.goto(path)
}
const purchase = (w: World, description = 'Corner Cafe') =>
  ({ type: 'add_transaction', account_id: w.accounts.Everyday!, date: w.today, amount: -usd(12.5), description, job_id: w.jobs.Dining! })
const suggest = (backend: Where['backend'], ai: Caller, w: World) =>
  sendSuggestion(backend.db.client(ai), { kind: 'purchases', group: null, reason: null, changes: [purchase(w)] }, aiKey())
/** What an AI suggested and this person approved. */
const spend = (backend: Where['backend'], ai: Caller, w: World, description?: string) => approved(backend.db, { me: { sub: ai.sub } }, [purchase(w, description)], ai)
const rename = (backend: Where['backend'], ai: Caller, w: World) =>
  approved(backend.db, { me: { sub: ai.sub } }, [{ type: 'change_job', job_id: w.jobs.Rent!, fields: ['name'], name: 'Rent and water' }], ai)

test.describe('how Settings is laid out', () => {
  const parts = (page: Page) => page.getByRole('main').getByRole('heading', { level: 2 })

  test('has one order at every size, and two columns only when wide', async ({ page, backend, person }, info) => {
    await world({ backend, person })
    await connected({ backend, person }, 'Helper')
    await open(page)
    await expect(row(page, 'Helper')).toBeVisible()
    await expect(parts(page)).toHaveText(['Connected AIs', 'Your data', 'Your check-in day', 'Your timezone', 'Leaving'])
    const left = async (name: string) => Math.round((await page.getByRole('region', { name, exact: true }).boundingBox())!.x)
    expect(await left('Your data')).toBe(await left('Connected AIs'))
    expect(await left('Leaving')).toBe(await left('Your check-in day'))
    expect((await left('Your check-in day')) > (await left('Connected AIs'))).toBe(info.project.name === 'desktop')
    expect(await filled(page)).toEqual([])
    expect([...(await faults(page)), ...(await faint(page))]).toEqual([])
  })

  test('shows only what there is before setup is finished', async ({ page }) => {
    await signIn(page)
    await page.getByRole('link', { name: 'Settings' }).click()
    await expect(parts(page)).toHaveText(['Connected AIs', 'Your data', 'Leaving'])
  })

  test('"Delete your account" starts at the left when it takes two lines', async ({ page }) => {
    await setTextSize(page, 32)
    await page.setViewportSize({ width: 320, height: 844 })
    await signIn(page)
    await page.getByRole('link', { name: 'Settings' }).click()
    const lines = await page.getByRole('link', { name: 'Delete your account' }).evaluate((link) => {
      const words = document.createRange()
      words.selectNodeContents(link)
      return [...words.getClientRects()].map((r) => Math.round(r.left))
    })
    expect(lines.length).toBeGreaterThan(1)
    expect(new Set(lines).size).toBe(1)
  })

  for (const text of [16, 32] as const) {
    test(`Settings, connecting an AI and deleting an account fit every width with text of ${text}px`, async ({ page, backend, person }) => {
      await setTextSize(page, text)
      await world({ backend, person })
      await connected({ backend, person }, 'Helper')
      await open(page)
      await button(page, 'Disconnect Helper').click()
      expect(await faultsAtEveryWidth(page)).toEqual({})
      await page.goto('/settings/delete-account')
      await expect(page.getByText('sam@example.test')).toBeVisible()
      expect(await faultsAtEveryWidth(page)).toEqual({})
      await page.goto(`/oauth/consent?authorization_id=${backend.askToConnect({ id: randomUUID(), name: 'Other', backTo: `${CLIENT_URL}/cb` })}`)
      await expect(button(page, "Don't connect")).toBeVisible()
      expect(await faultsAtEveryWidth(page)).toEqual({})
    })
  }
})

test.describe('connected AIs', () => {
  test('says none are connected only when that is so', async ({ page, backend, person, network }) => {
    await world({ backend, person })
    network.fail('GET', '/agent_grants', 'refused', TRIES)
    await open(page)
    await expect(ais(page).getByRole('alert')).toContainText("couldn't load which AIs", SLOW)
    await expect(ais(page)).not.toContainText('No AIs')
    await button(page, 'Try again').click()
    await expect(ais(page)).toContainText('No AIs are connected')
    await expect(ais(page)).toContainText(
      'In Claude, add a custom connector and paste this address. You will be brought here to choose what it may do, and until you say yes it sees nothing. ChatGPT needs a plan that allows custom connectors.',
    )
    await expect(ais(page)).not.toContainText('switched on')
    await expect(ais(page)).toContainText('/api/mcp')
    expect(await faults(page)).toEqual([])
  })

  test('lists each one, and changes what it may do from its next request on', async ({ page, backend, person }) => {
    const w = await world({ backend, person })
    const { who } = await connected({ backend, person }, 'Helper', 'read')
    await open(page)
    await expect(row(page, 'Helper')).toContainText('Can look')
    await expect(row(page, 'Helper')).toContainText("You haven't approved anything from it.")
    await expect(suggest(backend, who, w)).rejects.toMatchObject({ code: 'not_allowed' })
    await button(page, 'Change what Helper may do').click()
    await expect(page.getByRole('radio', { name: 'Can look', exact: false }).first()).toBeChecked()
    await page.getByRole('radio', { name: /^Can look and suggest/ }).check()
    await button(page, 'Save').click()
    await expect(ais(page).getByText("Helper can now look and suggest. Start a new conversation with it. If it still can't suggest, disconnect it and connect it again in the AI's app.")).toBeVisible()
    await suggest(backend, who, w)
    await spend(backend, who, w)
    // Nothing on the page still says that it can make changes.
    await expect(page.getByText(/make changes/i)).toHaveCount(0)
    await button(page, 'Change what Helper may do').click()
    await page.getByRole('radio', { name: /^Can look/ }).first().check()
    await button(page, 'Save').click()
    await expect(ais(page).getByText('Helper can now only look.')).toBeVisible()
    await expect(suggest(backend, who, w)).rejects.toMatchObject({ code: 'not_allowed' })
    await expect(row(page, 'Helper')).toContainText('You last approved something from it')
    expect(await faults(page)).toEqual([])
  })

  test('disconnects one, and ends its sign-in too', async ({ page, backend, person }) => {
    await world({ backend, person })
    const { who } = await connected({ backend, person }, 'Helper')
    await open(page)
    await button(page, 'Disconnect Helper').click()
    await expect(ais(page).getByText('What you approved stays, and so does your log of it.')).toBeVisible()
    await expect(ais(page).getByText('Anything it suggested stays for you to decide.')).toBeVisible()
    await button(page, 'Disconnect').click()
    await expect(ais(page).getByText('Helper is disconnected.')).toBeVisible()
    await expect(ais(page)).toContainText('No AIs are connected')
    await expect(loadLedger(backend.db.client(who))).rejects.toMatchObject({ code: 'no_access' })
    expect(backend.consents(person)).toEqual([])
  })

  test('says the truth when only its sign-in could not be ended, and finishes later', async ({ page, backend, person, network }) => {
    await world({ backend, person })
    const { who, clientId } = await connected({ backend, person }, 'Helper')
    await open(page)
    network.fail('DELETE', '/user/oauth/grants')
    await button(page, 'Disconnect Helper').click()
    await button(page, 'Disconnect').click()
    await expect(ais(page).getByText(/can't see or suggest anything here any more, but its sign-in/)).toBeVisible()
    await expect(loadLedger(backend.db.client(who))).rejects.toMatchObject({ code: 'no_access' })
    expect(backend.consents(person)).toEqual([clientId])
    await button(page, 'Finish disconnecting Helper').click()
    await expect(ais(page).getByText('Helper can no longer sign in.')).toBeVisible()
    expect(backend.consents(person)).toEqual([])
  })

  test('does not claim it is disconnected when that could not be saved', async ({ page, backend, person, network }) => {
    await world({ backend, person })
    const { clientId } = await connected({ backend, person }, 'Helper')
    await open(page)
    network.fail('PATCH', '/agent_grants')
    await button(page, 'Disconnect Helper').click()
    await button(page, 'Disconnect').click()
    await expect(ais(page).getByRole('alert')).toContainText("couldn't confirm")
    await expect(row(page, 'Helper')).toBeVisible()
    await expect(ais(page)).not.toContainText('is disconnected')
    expect(backend.consents(person)).toEqual([clientId])
    await button(page, 'Disconnect').click()
    await expect(ais(page).getByText('Helper is disconnected.')).toBeVisible()
  })

  test('shows a hostile name as short, plain text', async ({ page, backend, person }) => {
    await world({ backend, person })
    const name = `<img src=x onerror="document.title='owned'">\u202E${'W'.repeat(140)}`
    await connected({ backend, person }, name)
    await open(page)
    const title = ais(page).getByRole('heading', { level: 3 }).first()
    await expect(title).toContainText('<img src=x')
    expect((await title.textContent())!.length).toBeLessThanOrEqual(60)
    await expect(page).not.toHaveTitle('owned')
    expect(await page.locator('img').count()).toBe(0)
    expect(await faults(page)).toEqual([])
  })

  test('offline, says it cannot show them, and changes nothing', async ({ page, backend, person, network }) => {
    await world({ backend, person })
    await connected({ backend, person }, 'Helper')
    await open(page)
    await expect(row(page, 'Helper')).toBeVisible()
    await network.setOffline(true)
    await expect(button(page, 'Disconnect Helper')).toBeDisabled()
    await expect(button(page, 'Download everything')).toBeDisabled()
    await page.getByRole('link', { name: 'Home' }).click()
    await page.goBack()
    // Nothing is wrong, so it isn't red.
    await expect(ais(page).getByRole('alert')).toHaveClass(/\bnote\b/, SLOW)
    await page.getByRole('link', { name: 'Delete your account' }).click()
    await expect(button(page, 'Delete my account for good')).toBeDisabled()
  })
})

test.describe('what AIs have changed', () => {
  test('shows each change with what was there before, and undoes one', async ({ page, backend, person }) => {
    const w = await world({ backend, person })
    const { who } = await connected({ backend, person }, 'Helper')
    await rename(backend, who, w)
    await approved(backend.db, { me: person }, [{ type: 'move', from_job_id: null, to_job_id: w.jobs.Dining!, amount: usd(50) }], who)
    await open(page)
    await page.getByRole('link', { name: 'See what AIs have changed' }).click()
    await expect(heading(page, 'What AIs have changed')).toBeFocused()
    const cards = page.getByRole('main').locator('.cards > li')
    await expect(cards).toHaveCount(2)
    await expect(cards.first()).toContainText('Moved $50 from no job yet to Dining')
    await expect(cards.last()).toContainText('Changed the job "Rent"')
    await expect(cards.last()).toContainText(/Was Rent\s*Now Rent and water/)
    expect(await faults(page)).toEqual([])
    await cards.last().getByRole('button', { name: /^Undo/ }).click()
    await expect(cards.last()).toContainText(/Undone /)
    await expect(cards.last().getByRole('button')).toHaveCount(0)
    expect((await w.find('Rent')).name).toBe('Rent')
    expect(await w.holds('Dining')).toBe(usd(250))
  })

  test('shows what is so when the answer to an undo is lost', async ({ page, backend, person, network }) => {
    const w = await world({ backend, person })
    const { who } = await connected({ backend, person }, 'Helper')
    await rename(backend, who, w)
    await open(page, '/settings/ai-log')
    network.fail('POST', '/undo_agent_action', 'lost')
    await button(page, /^Undo/).click()
    await expect(page.getByText(/^Undone /)).toBeVisible()
    expect((await loadLedger(w.db)).jobs.find((j) => j.id === w.jobs.Rent)!.name).toBe('Rent')
  })

  test('comes in pages, and a page that fails is not the end', async ({ page, backend, person, network }) => {
    const w = await world({ backend, person })
    const { who } = await connected({ backend, person }, 'Helper')
    for (let i = 1; i <= 23; i++) await spend(backend, who, w, `Shop ${i}`)
    await open(page, '/settings/ai-log')
    await expect(page.getByText('at Shop 23', { exact: false })).toBeVisible()
    await expect(page.getByText('at Shop 1', { exact: false }).filter({ hasText: /Shop 1$/ })).toHaveCount(0)
    network.fail('GET', '/agent_actions', 'refused', TRIES)
    await button(page, 'Show earlier changes').click()
    await expect(page.getByRole('alert')).toContainText('There is more than you see here', SLOW)
    await button(page, 'Show earlier changes').click()
    for (const i of [1, 2, 3]) await expect(page.getByRole('heading', { name: `Added -$12.50 at Shop ${i}`, exact: true })).toBeVisible()
    await expect(page.locator('.cards > li')).toHaveCount(23)
  })

  test('that cannot be loaded is not shown as none', async ({ page, backend, person, network }) => {
    await world({ backend, person })
    await open(page)
    network.fail('GET', '/agent_actions', 'refused', TRIES)
    await page.getByRole('link', { name: 'See what AIs have changed' }).click()
    await expect(page.getByRole('alert')).toContainText("couldn't be loaded", SLOW)
    await expect(page.getByText('Nothing an AI suggested')).toHaveCount(0)
    await button(page, 'Try again').click()
    await expect(page.getByText("Nothing an AI suggested has been approved yet. When you approve something, it's listed here and can be undone.")).toBeVisible()
  })
})

test.describe('undoing from the log', () => {
  const LOG = '/settings/ai-log'
  const change = (job: string, patch: object) => ({ type: 'change_job', job_id: job, fields: Object.keys(patch), ...patch })
  const move = (to: string, dollars: number) => ({ type: 'move', from_job_id: null, to_job_id: to, amount: usd(dollars) })
  const question = (page: Page) => page.getByRole('region', { name: 'You have changed these since' })
  const about = (page: Page, name: string) => question(page).getByRole('group', { name })
  const card = (page: Page, text: string) => page.locator('li.card').filter({ hasText: text })
  const said = (page: Page, text: string | RegExp) => page.getByRole('status').filter({ hasText: text })
  /** The question before an undo that would leave the jobs with this much more than there is. */
  const shortBy = (page: Page, amount: string) => page.getByRole('region', { name: `This leaves your jobs with ${amount} more than you have. Undo anyway?`, exact: true })

  /** Suggestions from one piece of work, sent in this order, and approved in the order given, or the same. */
  async function plan(where: Where, w: World, all: object[], order = all.map((_, i) => i)): Promise<string[]> {
    const { who } = await connected(where, 'Claude')
    const ids: string[] = []
    for (const c of all) ids.push((await sendSuggestion(where.backend.db.client(who), { kind: 'plan', group: 'Pay off the card by June', reason: null, changes: [c] }, aiKey())).id)
    for (const i of order) await approve(where.backend.db, where.person, ids[i]!)
    return ids
  }
  /** As if the AI had made this change itself, before it could only suggest. */
  async function direct({ backend, person }: Where, id: string): Promise<string> {
    const call = randomUUID()
    await backend.db.owner(
      `insert into agent_actions (user_id, call_id, client_id, client_name, table_name, row_id, before, after)
       select user_id, $2, client_id, client_name, table_name, row_id, before, after from agent_actions where call_id = $1 order by id`, [id, call])
    await backend.db.owner('delete from agent_actions where call_id = $1', [id])
    await backend.db.owner('delete from ai_suggestions where id = $1 and user_id = $2', [id, person.sub])
    return call
  }
  const undone = async ({ backend, person }: Where) =>
    (await backend.db.owner("select id from ai_suggestions where user_id = $1 and state = 'undone'", [person.sub])).map((r) => r.id as string)

  test('a piece of work is one panel, and a question opens under what it is about', async ({ page, backend, person }) => {
    const where = { backend, person }
    const w = await world(where)
    await plan(where, w, [move(w.jobs.Dining!, 5), change(w.jobs.Dining!, { name: 'Eating out' })])
    await updateJob(w.db, w.jobs.Dining!, { name: 'Food' }, { today: w.today })
    await open(page, LOG)
    await expect(page.locator('.cards > li.card')).toHaveCount(1)
    const group = page.getByRole('region', { name: 'From Claude' })
    await expect(group.locator('li.call')).toHaveCount(2)
    await expect(page.locator('.card .card')).toHaveCount(0)
    await expect(group.locator('.work-head').getByRole('button', { name: 'Undo all 2' })).toBeVisible()

    await button(page, 'Undo: Changed the job "Dining"').click()
    await expect(group.locator('li.call', { hasText: 'Changed the job "Dining"' }).locator('.inset')).toBeVisible()
    await expect(question(page)).toHaveClass(/inset/)
    await button(page, 'Cancel').click()

    await button(page, 'Undo all 2').click()
    await expect(question(page)).toHaveClass(/inset/)
    await expect(group.locator('li.call .inset')).toHaveCount(0)
    const [asked, first] = [await question(page).boundingBox(), await group.locator('li.call').first().boundingBox()]
    expect(asked!.y + asked!.height).toBeLessThanOrEqual(first!.y)
  })

  for (const text of [16, 32] as const) {
    test(`the log and its question fit every width with text of ${text}px`, async ({ page, backend, person }) => {
      const where = { backend, person }
      const w = await world(where)
      await plan(where, w, [move(w.jobs.Dining!, 5), change(w.jobs.Dining!, { name: 'Eating out' })])
      await updateJob(w.db, w.jobs.Dining!, { name: 'Food' }, { today: w.today })
      await setTextSize(page, text)
      await open(page, LOG)
      await button(page, 'Undo all 2').click()
      await expect(question(page)).toBeVisible()
      for (const width of [320, 390, 900, 1280]) {
        await page.setViewportSize({ width, height: 844 })
        expect([...(await faults(page)), ...(await faint(page))], `${width}`).toEqual([])
      }
    })
  }

  test('undoing something untouched takes one press', async ({ page, backend, person }) => {
    const w = await world({ backend, person })
    const { who } = await connected({ backend, person }, 'Helper')
    await approved(backend.db, { me: person }, [move(w.jobs.Dining!, 50)], who)
    await w.spend('Dining', usd(220))
    await open(page, LOG)
    await button(page, 'Undo: Moved $50 from no job yet to Dining').click()
    await expect(said(page, /Undone .*Dining is overspent by \$20\./)).toBeVisible()
    await expect(page.getByRole('link', { name: 'Cover it' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Helper' })).toBeFocused()
    await expect(button(page, /^Undo/)).toHaveCount(0)
    expect(await w.holds('Dining')).toBe(-usd(20))
  })

  test('an undo that leaves less than no free money says so, whatever was undone', async ({ page, backend, person }) => {
    const w = await world({ backend, person })
    const { who } = await connected({ backend, person }, 'Helper')
    await approved(backend.db, { me: person }, [{ ...move(w.jobs.Dining!, 50), from_job_id: w.jobs.Rent! }], who)
    await approved(backend.db, { me: person }, [{ ...purchase(w, 'Refund'), amount: usd(100), job_id: null }], who)
    await w.spend('Dining', usd(220))
    await w.assign(null, 'Rent', usd(1900))
    await open(page, LOG)
    await button(page, /^Undo: Moved/).click()
    await button(page, 'Undo anyway').click()
    await expect(said(page, /^Undone .*Dining is overspent by \$20\./)).toContainText("You've assigned $20 more than you have.")
    await button(page, /^Undo: Added/).click()
    await shortBy(page, '$120').getByRole('button', { name: 'Undo anyway' }).click()
    const words = said(page, /^Undone .*You've assigned \$120 more than you have\./)
    await expect(words).toBeVisible()
    await expect(words.locator('li.warning')).toHaveCount(1)
    await expect(words.locator('li.warning svg')).toBeVisible()
    expect([...(await faults(page)), ...(await faint(page))]).toEqual([])
  })

  test('asks about each thing changed since', async ({ page, backend, person }) => {
    const w = await world({ backend, person })
    const { who } = await connected({ backend, person }, 'Helper')
    const id = await approved(backend.db, { me: person }, [change(w.jobs.Rent!, { name: 'Rent and water' }), { type: 'add_job', name: 'Tires', kind: 'goal', target: usd(600) }], who)
    await updateJob(w.db, w.jobs.Rent!, { name: 'Home' }, { today: w.today })
    w.jobs.Tires = id
    await w.assign(null, 'Tires', usd(5))
    await open(page, LOG)
    await button(page, /^Undo/).click()
    await expect(page.getByRole('heading', { name: 'You have changed these since' })).toBeFocused()
    await expect(about(page, 'The job "Home"')).toContainText('Name: Home')
    await expect(about(page, 'The job "Home"')).toContainText('Name: Rent')
    await expect(about(page, 'The job "Tires"')).toContainText('This job is in use, so it has to stay.')
    await expect(about(page, 'The job "Tires"').getByRole('radio')).toHaveCount(1)
    await expect(page.getByRole('radio', { name: 'Keep mine' })).toHaveCount(2)
    for (const mine of await page.getByRole('radio', { name: 'Keep mine' }).all()) await expect(mine).toBeChecked()
    expect([...(await faults(page)), ...(await faint(page))]).toEqual([])

    await button(page, 'Cancel').click()
    await expect(question(page)).toHaveCount(0)
    await expect(button(page, /^Undo/)).toBeFocused()
    expect([(await w.find('Rent')).name, await undone({ backend, person })]).toEqual(['Home', []])

    // Another time it starts from "Keep mine" again.
    await button(page, /^Undo/).click()
    await about(page, 'The job "Home"').getByRole('radio', { name: 'Put the old one back' }).check()
    await button(page, 'Undo').click()
    await expect(page.getByText('Undone, except what you kept')).toBeVisible()
    expect([(await w.find('Rent')).name, (await w.find('Tires')).name, await undone({ backend, person })]).toEqual(['Rent', 'Tires', [id]])
  })

  test('keeps their own version unless they say otherwise', async ({ page, backend, person }) => {
    const w = await world({ backend, person })
    const { who } = await connected({ backend, person }, 'Helper')
    await rename(backend, who, w)
    await updateJob(w.db, w.jobs.Rent!, { name: 'Home' }, { today: w.today })
    await open(page, LOG)
    await button(page, /^Undo/).click()
    await question(page).getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(page.getByText('You kept all of it, so nothing was put back')).toBeVisible()
    expect((await w.find('Rent')).name).toBe('Home')
    await page.reload()
    await expect(page.getByText('You kept all of it, so nothing was put back')).toBeVisible()
  })

  test('asks once about all the purchases they only checked, and one by one about the rest', async ({ page, backend, person }) => {
    const where = { backend, person }
    const w = await world(where)
    const { who } = await connected(where, 'Helper')
    await approved(backend.db, { me: person }, ['Corner Cafe', 'Bakery', 'Book Shop', 'Hardware Store'].map((name) => purchase(w, name)), who)
    const named = async (name: string) => (await w.load()).txns.find((t) => t.description === name)
    for (const name of ['Corner Cafe', 'Bakery']) await updateTxn(w.db, (await named(name))!.id, { confirmed: true })
    await updateTxn(w.db, (await named('Book Shop'))!.id, { confirmed: true, merchant: 'By hand' })
    await open(page, LOG)
    await button(page, /^Undo/).click()
    const checked = about(page, 'You have checked 2 of these since')
    await expect(checked.getByRole('radio', { name: 'Keep them' })).toBeChecked()
    expect((await question(page).getByRole('list', { name: 'Those you have checked' }).getByRole('listitem').allTextContents()).toSorted()).toEqual(['Bakery, -$12.50', 'Corner Cafe, -$12.50'])
    await expect(question(page).getByRole('group')).toHaveCount(2)
    await expect(about(page, 'By hand, -$12.50').getByRole('radio', { name: 'Keep mine' })).toBeChecked()
    expect([...(await faults(page)), ...(await faint(page))]).toEqual([])
    await checked.getByRole('radio', { name: 'Take them out' }).check()
    await button(page, 'Undo').click()
    await expect(said(page, 'Undone, except what you kept')).toBeVisible()
    expect((await w.load()).txns).toMatchObject([{ merchant: 'By hand' }])
    await page.reload()
    await expect(page.getByText('Undone, except what you kept')).toBeVisible()
  })

  test('keeps what they checked unless they say otherwise', async ({ page, backend, person }) => {
    const where = { backend, person }
    const w = await world(where)
    const { who } = await connected(where, 'Helper')
    await approved(backend.db, { me: person }, ['Corner Cafe', 'Bakery', 'Book Shop'].map((name) => purchase(w, name)), who)
    const all = (await w.load()).txns
    for (const t of all.slice(0, 2)) await updateTxn(w.db, t.id, { confirmed: true })
    await open(page, LOG)
    await button(page, /^Undo/).click()
    await expect(page.getByRole('heading', { name: 'You have checked 2 of these since' })).toBeFocused()
    await button(page, 'Undo').click()
    await expect(said(page, 'Undone, except what you kept')).toBeVisible()
    expect((await w.load()).txns.map((t) => t.id).toSorted()).toEqual(all.slice(0, 2).map((t) => t.id).toSorted())
  })

  test('asks before it leaves the jobs with more than there is', async ({ page, backend, person }) => {
    const where = { backend, person }
    const w = await world(where)
    const { who } = await connected(where, 'Helper')
    const id = await approved(backend.db, { me: person }, [{ ...purchase(w, 'Refund'), amount: usd(100), job_id: null }], who)
    await w.assign(null, 'Rent', summary(await w.load()).noJobYet)
    await open(page, LOG)
    await button(page, /^Undo/).click()
    const asked = shortBy(page, '$100')
    await expect(asked.getByRole('heading')).toBeFocused()
    await expect(asked.getByRole('button')).toHaveText(['Undo anyway', 'Cancel'])
    await expect(button(page, 'Undo anyway')).toHaveClass('button outline')
    await expect(page.locator('.decide button.button:not(.outline):not(.text)')).toHaveCount(0)
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      expect([...(await faults(page)), ...(await faint(page))]).toEqual([])
    }
    expect([await undone(where), (await w.load()).txns.length]).toEqual([[], 1])

    await button(page, 'Cancel').click()
    await expect(asked).toHaveCount(0)
    await expect(button(page, /^Undo/)).toBeFocused()
    expect([await undone(where), (await w.load()).txns.length]).toEqual([[], 1])

    await button(page, /^Undo/).click()
    await expect(asked.getByRole('heading')).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(button(page, 'Undo anyway')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(said(page, /^Undone /)).toContainText("You've assigned $100 more than you have.")
    await expect(page.getByRole('heading', { name: 'Helper' })).toBeFocused()
    expect([await undone(where), (await w.load()).txns.length]).toEqual([[id], 0])
  })

  test('asks that after what they changed, as its own step', async ({ page, backend, person }) => {
    const where = { backend, person }
    const w = await world(where)
    const { who } = await connected(where, 'Helper')
    await approved(backend.db, { me: person }, ['Refund', 'Gift'].map((name) => ({ ...purchase(w, name), amount: usd(100), job_id: null })), who)
    for (const name of ['Refund', 'Gift']) await updateTxn(w.db, (await w.load()).txns.find((t) => t.description === name)!.id, { merchant: `My ${name}` })
    await w.assign(null, 'Rent', summary(await w.load()).noJobYet)
    await open(page, LOG)
    const [refund, gift] = ['My Refund, $100', 'My Gift, $100'].map((name) => about(page, name))
    await button(page, /^Undo/).click()
    await refund!.getByRole('radio', { name: 'Put the old one back' }).check()
    await button(page, 'Undo').click()
    // Only what they put back counts.
    await expect(shortBy(page, '$100').getByRole('heading')).toBeFocused()
    await expect(question(page)).toHaveCount(0)
    await button(page, 'Cancel').click()
    await expect(shortBy(page, '$100')).toHaveCount(0)

    // It starts afresh.
    await button(page, /^Undo/).click()
    for (const one of [refund!, gift!]) await expect(one.getByRole('radio', { name: 'Keep mine' })).toBeChecked()
    await refund!.getByRole('radio', { name: 'Put the old one back' }).check()
    await button(page, 'Undo').click()
    await button(page, 'Undo anyway').click()
    await expect(said(page, 'Undone, except what you kept')).toContainText("You've assigned $100 more than you have.")
    expect((await w.load()).txns).toMatchObject([{ merchant: 'My Gift' }])
  })

  for (const no of ['Cancel', 'Stop here'] as const) {
    test(`"${no}" at the amount forgets what they chose`, async ({ page, backend, person }) => {
      const where = { backend, person }
      const w = await world(where)
      const { who } = await connected(where, 'Helper')
      const all: object[][] = [['Refund', 'Gift'].map((name) => ({ ...purchase(w, name), amount: usd(100), job_id: null }))]
      // In a group, this one is undone first.
      if (no === 'Stop here') all.push([{ ...purchase(w), job_id: w.jobs.Dining! }])
      const ids: string[] = []
      for (const changes of all) ids.push((await sendSuggestion(backend.db.client(who), { kind: 'purchases', group: 'June', reason: null, changes }, aiKey())).id)
      for (const id of ids) await approve(backend.db, person, id)
      const added = async () => (await w.load()).txns.filter((t) => t.amount === usd(100)).map((t) => t.id)
      for (const id of await added()) await updateTxn(w.db, id, { confirmed: true })
      await w.assign(null, 'Rent', summary(await w.load()).noJobYet)
      await open(page, LOG)
      await button(page, /^Undo/).first().click()
      await page.getByRole('radio', { name: 'Take them out' }).check()
      await button(page, 'Undo').click()
      await expect(shortBy(page, '$200')).toBeVisible()
      await button(page, no).click()
      await expect(shortBy(page, '$200')).toHaveCount(0)

      await button(page, /^Undo/).first().click()
      await expect(page.getByRole('radio', { name: 'Keep them' })).toBeChecked()
      await button(page, 'Undo').click()
      await expect(said(page, /except what you kept|You kept/).first()).toBeVisible()
      expect(await added()).toHaveLength(2)
    })
  }

  test('asks again when the amount is another by the time they say yes', async ({ page, backend, person }) => {
    const where = { backend, person }
    const w = await world(where)
    const { who } = await connected(where, 'Helper')
    const id = await approved(backend.db, { me: person }, [{ ...purchase(w, 'Refund'), amount: usd(100), job_id: null }], who)
    await w.assign(null, 'Rent', summary(await w.load()).noJobYet)
    await open(page, LOG)
    await button(page, /^Undo/).click()
    await expect(shortBy(page, '$100')).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
    await w.spend(null, usd(30))
    await button(page, 'Undo anyway').click()
    await expect(shortBy(page, '$130').getByRole('heading')).toBeFocused()
    await expect(shortBy(page, '$130').getByRole('alert')).toHaveText("Something changed again after you chose, so this isn't undone yet. Look again.")
    expect(await undone(where)).toEqual([])
    await button(page, 'Undo anyway').click()
    await expect(said(page, /^Undone /)).toContainText("You've assigned $130 more than you have.")
    expect(await undone(where)).toEqual([id])
  })

  test('a yes whose answer is lost shows what is so', async ({ page, backend, person, network }) => {
    const where = { backend, person }
    const w = await world(where)
    const { who } = await connected(where, 'Helper')
    await approved(backend.db, { me: person }, [{ ...purchase(w, 'Refund'), amount: usd(100), job_id: null }], who)
    await w.assign(null, 'Rent', summary(await w.load()).noJobYet)
    await open(page, LOG)
    // The question itself first: nothing was undone, and nothing says that it was.
    network.fail('POST', '/undo_agent_action', 'lost')
    await button(page, /^Undo/).click()
    await expect(page.getByRole('alert')).toHaveText("We got no answer, and it isn't undone so far. Look again before trying again.")
    await button(page, /^Undo/).click()
    await expect(shortBy(page, '$100')).toBeVisible()
    network.fail('POST', '/undo_agent_action', 'lost')
    await button(page, 'Undo anyway').click()
    await expect(said(page, /^Undone /)).toContainText("You've assigned $100 more than you have.")
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test('says why nothing was undone when they had left before it could ask', async ({ page, backend, person, network }) => {
    const where = { backend, person }
    const w = await world(where)
    const { who } = await connected(where, 'Helper')
    await approved(backend.db, { me: person }, [{ ...purchase(w, 'Refund'), amount: usd(100), job_id: null }], who)
    await w.assign(null, 'Rent', summary(await w.load()).noJobYet)
    await open(page, LOG)
    const release = network.hold('/undo_agent_action')
    await button(page, /^Undo/).click()
    await release.reached
    await page.getByRole('link', { name: 'Home' }).first().click()
    release('sent')
    await expect(notices(page)).toContainText('That would leave your jobs with more than you have, so nothing was done.')
  })

  test('a group stops to ask at the one that would leave too little, and goes on after a yes', async ({ page, backend, person }) => {
    const where = { backend, person }
    const w = await world(where)
    // All that is free, given back from Dining, and then given to Rent.
    const ids = await plan(where, w, [move(w.jobs.Dining!, 3), { type: 'move', from_job_id: w.jobs.Dining!, to_job_id: null, amount: usd(150) }, move(w.jobs.Dining!, 5)])
    await w.assign(null, 'Rent', summary(await w.load()).noJobYet)
    await open(page, LOG)
    await button(page, 'Undo all 3').click()
    await expect(said(page, '1 of 3 undone.')).toBeVisible()
    // The $5 is free again.
    const asked = shortBy(page, '$145')
    await expect(asked.getByRole('heading')).toBeFocused()
    await expect(asked.getByText('Moved $150 from Dining to no job yet', { exact: true })).toBeVisible()
    await expect(asked.getByText(/^Approved [A-Z][a-z]{2} \d/)).toBeVisible()
    await expect(asked).toContainText('Then the other one is undone too.')
    await expect(asked.getByRole('button')).toHaveText(['Undo anyway', 'Stop here'])
    expect([...(await faults(page)), ...(await faint(page))]).toEqual([])
    await button(page, 'Stop here').click()
    await expect(said(page, '1 of 3 undone.')).toBeVisible()
    expect(await undone(where)).toEqual([ids[2]])

    await button(page, 'Undo all 2').click()
    await expect(asked.getByRole('button')).toHaveText(['Undo anyway', 'Cancel'])
    await button(page, 'Undo anyway').click()
    await expect(said(page, 'All 2 undone.')).toContainText("You've assigned $142 more than you have.")
    expect([(await undone(where)).length, await w.holds('Dining')]).toEqual([3, usd(200)])
  })

  test('says so when the money goes back to an archived job', async ({ page, backend, person }) => {
    const where = { backend, person }
    const w = await world(where)
    const { who } = await connected(where, 'Helper')
    await approved(backend.db, { me: person }, [{ type: 'move', from_job_id: w.jobs.Dining!, to_job_id: w.jobs.Rent!, amount: usd(200) }], who)
    await updateJob(w.db, w.jobs.Dining!, { archived: true }, { today: w.today })
    await open(page, LOG)
    await button(page, /^Undo/).click()
    await expect(said(page, /Undone .*Dining is archived, and now holds \$200\./)).toBeVisible()
  })

  test('asks again when something changes after they chose', async ({ page, backend, person }) => {
    const w = await world({ backend, person })
    const { who } = await connected({ backend, person }, 'Helper')
    await rename(backend, who, w)
    await updateJob(w.db, w.jobs.Rent!, { name: 'Home' }, { today: w.today })
    await open(page, LOG)
    await button(page, /^Undo/).click()
    await page.getByRole('radio', { name: 'Put the old one back' }).check()
    await updateJob(w.db, w.jobs.Rent!, { name: 'House' }, { today: w.today })
    await button(page, 'Undo').click()
    await expect(page.getByRole('alert')).toContainText("Something changed again after you chose, so this isn't undone yet. Look again.")
    await expect(about(page, 'The job "House"').getByRole('radio', { name: 'Keep mine' })).toBeChecked()
    expect([(await w.find('Rent')).name, await undone({ backend, person })]).toEqual(['House', []])
  })

  test('says beside half of a transfer what becomes of the other', async ({ page, backend, person }) => {
    const w = await world({ backend, person })
    await w.account('Savings', 'savings', usd(100))
    const { who } = await connected({ backend, person }, 'Helper')
    await approved(backend.db, { me: person }, [
      { ...purchase(w, 'To savings'), job_id: null }, { ...purchase(w, 'From checking'), account_id: w.accounts.Savings!, amount: usd(12.5), job_id: null },
    ], who)
    const [out, back] = (await w.load()).txns.toSorted((a, b) => a.amount - b.amount)
    await saveTransfer(w.db, { outTxnId: out!.id, inTxnId: back!.id })
    await open(page, LOG)
    await button(page, /^Undo/).click()
    const words = 'The other half of its transfer goes, so it will no longer be linked and needs checking again.'
    const half = about(page, 'To Savings, -$12.50')
    await expect(half).not.toContainText(words)
    await about(page, 'From Checking, $12.50').getByRole('radio', { name: 'Put the old one back' }).check()
    await expect(half).toContainText(words)
    await expect(half).not.toContainText('Part of a transfer: Yes')
    await expect(half).not.toContainText('Checked: Yes')
    await button(page, 'Undo').click()
    await expect(page.getByText('Undone, except what you kept')).toBeVisible()
    expect((await w.load()).txns).toMatchObject([{ id: out!.id, transferId: null, confirmed: false }])
  })

  test('one button undoes a whole group, last approved first', async ({ page, backend, person }) => {
    const where = { backend, person }
    const w = await world(where)
    // Undone in the order they were sent, the second would look like a change of the person's own.
    const ids = await plan(where, w, [change(w.jobs.Rent!, { name: 'Two' }), change(w.jobs.Rent!, { name: 'One' }), move(w.jobs.Dining!, 50)], [1, 0, 2])
    await open(page, LOG)
    const group = page.getByRole('region', { name: 'From Claude' })
    await expect(group).toContainText('3 approved')
    await expect(group).toContainText('“Pay off the card by June”')
    await expect(group.locator('li.call')).toHaveCount(3)
    await button(page, 'Undo all 3').click()
    await expect(said(page, 'All 3 undone.')).toBeVisible()
    await expect(page.getByText('You have changed these since')).toHaveCount(0)
    await expect(group.getByText(/^Undone /)).toHaveCount(3)
    await expect(page.getByRole('heading', { name: 'From Claude' })).toBeFocused()
    expect([(await w.find('Rent')).name, await w.holds('Dining')]).toEqual(['Rent', usd(200)])
    expect((await undone(where)).toSorted()).toEqual(ids.toSorted())
  })

  test('one approved elsewhere since is shown before it can be undone', async ({ page, backend, person }) => {
    const where = { backend, person }
    const w = await world(where)
    const ids = await plan(where, w, [move(w.jobs.Dining!, 5), move(w.jobs.Dining!, 7), move(w.jobs.Dining!, 11)], [0, 1])
    await open(page, LOG)
    await button(page, 'Undo all 2').waitFor()
    await approve(backend.db, person, ids[2]!)
    await button(page, 'Undo all 2').click()
    await expect(said(page, 'All 2 undone.')).toBeVisible()
    expect((await undone(where)).toSorted()).toEqual([ids[0], ids[1]].toSorted())
    const group = page.getByRole('region', { name: 'From Claude' })
    await expect(group).toContainText('1 approved')
    await expect(group.locator('li.call')).toHaveCount(3)
    await expect(group.locator('li.call').first()).toContainText('Moved $11')
    await expect(page.getByText(/shown here|changed nothing/)).toHaveCount(0)
  })

  test('the log loads again when the page comes back, and what it shows stays until then', async ({ page, backend, person, network }) => {
    const where = { backend, person }
    const w = await world(where)
    const ids = await plan(where, w, [move(w.jobs.Dining!, 5), move(w.jobs.Dining!, 7), move(w.jobs.Dining!, 11)], [0, 1])
    await open(page, LOG)
    await button(page, 'Undo all 2').waitFor()
    await approve(backend.db, person, ids[2]!)
    const comeBack = () => page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')))
    const release = network.hold('/agent_actions', 'GET')
    await comeBack()
    await release.reached
    await expect(button(page, 'Undo all 2')).toBeVisible()
    release('sent')
    await expect(button(page, 'Undo all 3')).toBeVisible()
    await expect(page.getByRole('region', { name: 'From Claude' }).locator('li.call')).toHaveCount(3)
  })

  const comeBack = (page: Page) => page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')))
  /** Too many for one page of the log, each on its own. */
  async function many(where: Where, w: World, n: number): Promise<Caller> {
    const { who } = await connected(where, 'Claude')
    for (let i = 1; i <= n; i++) await spend(where.backend, who, w, `Shop ${i}`)
    return who
  }

  test('earlier changes that were asked for stay when the log loads again', async ({ page, backend, person, network }) => {
    const w = await world({ backend, person })
    const who = await many({ backend, person }, w, 23)
    await open(page, LOG)
    const cards = page.locator('li.card')
    await expect(cards).toHaveCount(20)
    const release = network.hold('/agent_actions', 'GET')
    await comeBack(page)
    await release.reached
    await button(page, 'Show earlier changes').click()
    await expect(cards).toHaveCount(23)
    const first = cards.nth(20).getByRole('heading', { level: 2 })
    await expect(first).toBeFocused()
    release('sent')
    // One that is new here shows that it did load again.
    await spend(backend, who, w, 'Shop 24')
    await comeBack(page)
    await expect(card(page, 'at Shop 24')).toBeVisible()
    await expect(cards).toHaveCount(24)
    await expect(cards.nth(21).getByRole('heading', { level: 2 })).toBeFocused()
  })

  test('the log waits to load again while a question is open or an undo is running', async ({ page, backend, person, network }) => {
    const w = await world({ backend, person })
    const { who } = await connected({ backend, person }, 'Claude')
    await approved(backend.db, { me: person }, [change(w.jobs.Rent!, { name: 'Rent and water' })], who)
    await updateJob(w.db, w.jobs.Rent!, { name: 'Home' }, { today: w.today })
    for (let i = 1; i <= 19; i++) await spend(backend, who, w, `Shop ${i}`)
    await open(page, LOG)
    const cards = page.locator('li.card')
    await expect(cards).toHaveCount(20)
    // A load that is under way when the question opens is left too.
    const release = network.hold('/agent_actions', 'GET')
    await comeBack(page)
    await release.reached
    await cards.last().getByRole('button', { name: /^Undo/ }).click()
    const old = about(page, 'The job "Home"').getByRole('radio', { name: 'Put the old one back' })
    await old.check()
    await spend(backend, who, w, 'Shop 20')
    release('sent')
    await comeBack(page)
    // Long enough for a load, if there were one.
    await page.waitForTimeout(1_000)
    await expect(old).toBeChecked()
    await expect(card(page, 'at Shop 20')).toHaveCount(0)

    const undoing = network.hold('/undo_agent_action')
    await button(page, 'Undo').click()
    await undoing.reached
    await comeBack(page)
    await page.waitForTimeout(1_000)
    await expect(card(page, 'at Shop 20')).toHaveCount(0)
    undoing('sent')
    await expect(said(page, /^Undone /)).toBeVisible()
    await expect(card(page, 'at Shop 20')).toBeVisible()
    await expect(cards).toHaveCount(21)
    await expect(card(page, 'Rent and water').getByRole('heading', { level: 2 })).toBeFocused()
    expect((await w.find('Rent')).name).toBe('Rent')
  })

  test('a question ends, and holds nothing up, once its card is no longer on the page', async ({ page, backend, person }) => {
    test.setTimeout(90_000)
    const w = await world({ backend, person })
    const { who } = await connected({ backend, person }, 'Claude')
    await approved(backend.db, { me: person }, [change(w.jobs.Rent!, { name: 'Rent and water' })], who)
    await updateJob(w.db, w.jobs.Rent!, { name: 'Home' }, { today: w.today })
    for (let i = 1; i <= 21; i++) await spend(backend, who, w, `Shop ${i}`)
    await open(page, LOG)
    const cards = page.locator('li.card')
    await expect(cards).toHaveCount(20)
    await button(page, 'Show earlier changes').click()
    await expect(cards).toHaveCount(22)
    // What became of it can't be read, so the log starts afresh, without the last two.
    let left = TRIES
    await page.route((url) => url.searchParams.get('select') === 'id,call_id,undone_at,kept', (route) => (left-- > 0 ? route.abort('connectionfailed') : route.fallback()))
    await cards.last().getByRole('button', { name: /^Undo/ }).click()
    await expect(cards).toHaveCount(20, { timeout: 40_000 })
    expect(left).toBeLessThanOrEqual(0)
    await expect(heading(page, 'What AIs have changed')).toBeFocused()

    await spend(backend, who, w, 'Shop 22')
    await comeBack(page)
    await expect(card(page, 'at Shop 22')).toBeVisible()
    // That goes back as far as the page did, and the one it asked about is on it again.
    await expect(card(page, 'Rent and water')).toBeVisible()
    await expect(page.getByRole('radio')).toHaveCount(0)
    await expect(card(page, 'Rent and water').getByRole('button', { name: /^Undo/ })).toBeEnabled()
    expect(await undone({ backend, person })).toEqual([])
  })

  for (const isFirst of [true, false]) {
    test(`a group whose ${isFirst ? 'first' : 'second'} gets no answer says so only until it turns out to be undone`, async ({ page, backend, person, network }) => {
      const where = { backend, person }
      const w = await world(where)
      await plan(where, w, [move(w.jobs.Dining!, 5), move(w.jobs.Dining!, 7), move(w.jobs.Dining!, 11)])
      await open(page, LOG)
      await button(page, 'Undo all 3').waitFor()
      const release = network.hold('/undo_agent_action')
      if (isFirst) network.fail('POST', '/undo_agent_action', 'late')
      await button(page, 'Undo all 3').click()
      await release.reached
      // Only once the first is on its way is this about the second.
      if (!isFirst) network.fail('POST', '/undo_agent_action', 'late')
      release('sent')
      await expect(page.getByRole('alert')).toContainText("it isn't undone so far")
      const far = page.getByRole('status').filter({ hasText: 'of 3 undone.' })
      await expect(far).toHaveCount(isFirst ? 0 : 1)
      expect((await network.deliverLate()).map((a) => a.status)).toEqual([200])
      await comeBack(page)
      await expect(said(page, isFirst ? '1 of 3 undone.' : '2 of 3 undone.')).toBeVisible()
      await expect(page.getByRole('alert')).toHaveCount(0)
      await expect(page.getByText(/^Undone [A-Z]/)).toHaveCount(isFirst ? 1 : 2)
    })
  }

  test('when it reaches one with changes it stops and asks, and says how far it got', async ({ page, backend, person }) => {
    const where = { backend, person }
    const w = await world(where)
    const ids = await plan(where, w, [
      move(w.jobs.Dining!, 5), move(w.jobs.Dining!, 7), change(w.jobs.Dining!, { name: 'Eating out' }),
      // It has that amount already, so the log has nothing for it.
      change(w.jobs.Rent!, { target: usd(1400) }), move(w.jobs.Dining!, 11),
    ])
    await updateJob(w.db, w.jobs.Dining!, { name: 'Food' }, { today: w.today })
    await open(page, LOG)
    await expect(page.getByText("1 of these isn't shown here, because it changed nothing.")).toBeVisible()
    await button(page, 'Undo all 5').click()
    await expect(said(page, '2 of 5 undone.')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'You have changed these since' })).toBeFocused()
    await expect(question(page)).toContainText('Then the other 2 are undone too.')
    await expect(question(page).getByText('Changed the job "Dining"', { exact: true })).toBeVisible()
    await expect(question(page).getByText(/^Approved [A-Z][a-z]{2} \d/)).toBeVisible()
    expect((await undone(where)).toSorted()).toEqual([ids[3], ids[4]].toSorted())
    await expect(page.getByText(/^Undone /)).toHaveCount(1)

    await expect(button(page, 'Cancel')).toHaveCount(0)
    await button(page, 'Stop here').click()
    await expect(said(page, '2 of 5 undone.')).toBeVisible()
    await button(page, 'Undo all 3').click()
    await page.getByRole('radio', { name: 'Put the old one back' }).check()
    await question(page).getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(said(page, 'All 3 undone.')).toBeVisible()
    expect([(await w.find('Dining')).name, await w.holds('Dining')]).toEqual(['Dining', usd(200)])
    expect(await undone(where)).toHaveLength(5)
  })

  test('goes on with the rest after the answer, and counts from the first press', async ({ page, backend, person }) => {
    const where = { backend, person }
    const w = await world(where)
    await plan(where, w, [move(w.jobs.Dining!, 5), change(w.jobs.Dining!, { name: 'Eating out' }), move(w.jobs.Dining!, 11)])
    await updateJob(w.db, w.jobs.Dining!, { name: 'Food' }, { today: w.today })
    await open(page, LOG)
    await button(page, 'Undo all 3').click()
    await expect(said(page, '1 of 3 undone.')).toBeVisible()
    await question(page).getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(said(page, 'All 3 undone, except what you kept.')).toBeVisible()
    await expect(page.getByRole('region', { name: 'From Claude' })).toContainText('Nothing left to undo')
    expect([(await w.find('Dining')).name, await w.holds('Dining')]).toEqual(['Food', usd(200)])
  })

  test('never counts past the last one while it loads again', async ({ page, backend, person, network }) => {
    const where = { backend, person }
    const w = await world(where)
    await plan(where, w, [move(w.jobs.Dining!, 5), move(w.jobs.Dining!, 7)])
    await open(page, LOG)
    await button(page, 'Undo all 2').waitFor()
    const release = network.hold('/jobs', 'GET')
    await button(page, 'Undo all 2').click()
    await release.reached
    expect(await undone(where)).toHaveLength(2)
    await expect(button(page, 'Undoing 2 of 2...')).toBeDisabled()
    release('sent')
    await expect(said(page, 'All 2 undone.')).toBeVisible()
  })

  for (const [how, path, words] of [
    ['could not be looked at', '/undo_conflicts', "The next one didn't go through. Try again."],
    ['got no answer', '/undo_agent_action', "We got no answer about the next one, and it isn't undone so far. Look again before trying again."],
  ] as const) {
    test(`says how far it got when the next one ${how}`, async ({ page, backend, person, network }) => {
      const where = { backend, person }
      const w = await world(where)
      const ids = await plan(where, w, [move(w.jobs.Dining!, 5), move(w.jobs.Dining!, 7), move(w.jobs.Dining!, 11)])
      await open(page, LOG)
      await button(page, 'Undo all 3').waitFor()
      const release = network.hold('/undo_agent_action')
      await button(page, 'Undo all 3').click()
      // Only once the first is on its way is this about the second.
      await release.reached
      network.fail('POST', path, 'refused')
      release('sent')
      await expect(said(page, '1 of 3 undone.')).toBeVisible()
      await expect(page.getByRole('alert')).toContainText(words)
      await expect(button(page, 'Undo all 2')).toBeFocused()
      expect(await undone(where)).toEqual([ids[2]])
    })
  }

  test('says nothing of what they kept when another device had already put it back', async ({ page, backend, person }) => {
    const where = { backend, person }
    const w = await world(where)
    const ids = await plan(where, w, [move(w.jobs.Dining!, 5), change(w.jobs.Dining!, { name: 'Eating out' }), move(w.jobs.Dining!, 11)])
    await updateJob(w.db, w.jobs.Dining!, { name: 'Food' }, { today: w.today })
    await open(page, LOG)
    await button(page, 'Undo all 3').click()
    await expect(about(page, 'The job "Food"').getByRole('radio', { name: 'Keep mine' })).toBeChecked()
    await undoCall(w.db, ids[1]!, (await loadConflicts(w.db, ids[1]!)).map(({ table, id, now }) => ({ table, id, now, keep: false })))
    await question(page).getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(said(page, /^All 3 undone/)).toHaveText('All 3 undone.')
    expect((await w.find('Dining')).name).toBe('Dining')
  })

  test('a name that looks like another fact stays on its own line', async ({ page, backend, person }) => {
    const where = { backend, person }
    const w = await world(where)
    const { who } = await connected(where, 'Helper')
    await approved(backend.db, { me: person }, [change(w.jobs.Rent!, { name: 'Rent and water', target: usd(1500) })], who)
    await updateJob(w.db, w.jobs.Rent!, { name: 'Home · Amount: $5' }, { today: w.today })
    await open(page, LOG)
    await button(page, /^Undo/).click()
    await expect(about(page, 'The job "Home · Amount: $5"').locator('.hint > span')).toHaveText([
      'Name: Home · Amount: $5', 'Amount: $1,500', 'Name: Rent', 'Amount: $1,400',
    ])
  })

  test("focus goes to the group's heading when the one left is not on the page", async ({ page, backend, person, network }) => {
    const where = { backend, person }
    const w = await world(where)
    // The first changes nothing, so the log has no card for it.
    await plan(where, w, [change(w.jobs.Rent!, { target: usd(1400) }), move(w.jobs.Dining!, 5)])
    await open(page, LOG)
    await button(page, 'Undo all 2').waitFor()
    const release = network.hold('/undo_agent_action')
    await button(page, 'Undo all 2').click()
    await release.reached
    network.fail('POST', '/undo_conflicts', 'refused')
    release('sent')
    await expect(said(page, '1 of 2 undone.')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'From Claude' })).toBeFocused()
  })

  test('focus stays with the group when one of it is left', async ({ page, backend, person }) => {
    const where = { backend, person }
    const w = await world(where)
    await plan(where, w, [change(w.jobs.Dining!, { name: 'Eating out' }), move(w.jobs.Dining!, 11)])
    await updateJob(w.db, w.jobs.Dining!, { name: 'Food' }, { today: w.today })
    await open(page, LOG)
    await button(page, 'Undo all 2').click()
    await expect(said(page, '1 of 2 undone.')).toBeVisible()
    await button(page, 'Stop here').click()
    await expect(button(page, 'Undo: Changed the job "Dining"')).toBeFocused()
  })

  for (const isGrouped of [false, true]) {
    test(`one that cannot be read can still be decided, ${isGrouped ? 'in a group' : 'alone'}`, async ({ page, backend, person }) => {
      const where = { backend, person }
      const w = await world(where)
      const ids = await plan(where, w, [change(w.jobs.Rent!, { name: 'Rent and water' }), ...(isGrouped ? [move(w.jobs.Dining!, 5)] : [])])
      // The database takes any change to the log for an undo, so the row is put in again.
      await backend.db.owner(
        `with old as (delete from agent_actions where call_id = $1 returning *)
         insert into agent_actions (user_id, call_id, client_id, client_name, table_name, row_id, before, after)
         select user_id, call_id, client_id, client_name, table_name, row_id, jsonb_set(before, '{due_date}', '"2026-99-99"'), after from old`, [ids[0]])
      await updateJob(w.db, w.jobs.Rent!, { name: 'Home' }, { today: w.today })
      await open(page, LOG)
      await button(page, isGrouped ? 'Undo all 2' : /^Undo/).click()
      const job = about(page, 'The job "Home"')
      await expect(job).toContainText("This version of the app can't show what this was.")
      await expect(job.getByRole('radio')).toHaveCount(2)
      await expect(job.getByRole('radio', { name: 'Keep mine' })).toBeChecked()
      await question(page).getByRole('button', { name: 'Undo', exact: true }).click()
      await expect(page.getByText(/^(Undone |You kept all of it)/)).toHaveCount(ids.length)
      expect([(await w.find('Rent')).name, (await undone(where)).length]).toEqual(['Home', ids.length])
    })
  }

  test('one undone on another device, or whose answer is lost, does not stop a group', async ({ page, backend, person, network }) => {
    const where = { backend, person }
    const w = await world(where)
    const ids = await plan(where, w, [move(w.jobs.Dining!, 5), move(w.jobs.Dining!, 7), move(w.jobs.Dining!, 11)])
    await open(page, LOG)
    await expect(button(page, 'Undo all 3')).toBeEnabled()
    await undoCall(w.db, ids[1]!, [])
    network.fail('POST', '/undo_agent_action', 'lost')
    await button(page, 'Undo all 3').click()
    await expect(said(page, 'All 3 undone.')).toBeVisible()
    expect(await w.holds('Dining')).toBe(usd(200))
  })

  test('one that never arrived is not said to be undone, and can be tried again', async ({ page, backend, person, network }) => {
    const where = { backend, person }
    const w = await world(where)
    await plan(where, w, [move(w.jobs.Dining!, 5), move(w.jobs.Dining!, 7), move(w.jobs.Dining!, 11)])
    await open(page, LOG)
    await button(page, 'Undo all 3').waitFor()
    const release = network.hold('/undo_agent_action')
    await button(page, 'Undo all 3').click()
    await expect(button(page, 'Undoing 1 of 3...')).toBeDisabled()
    await expect(page.locator('.decide button:enabled')).toHaveCount(0)
    release('dropped')
    await expect(page.getByRole('alert')).toContainText("We got no answer, and it isn't undone so far. Look again before trying again.")
    await expect(page.getByText(/^Undone |\d undone\./)).toHaveCount(0)
    await expect(button(page, 'Undo all 3')).toBeFocused()
    expect(await undone(where)).toEqual([])
    await button(page, 'Undo all 3').click()
    await expect(said(page, 'All 3 undone.')).toBeVisible()
  })

  const NO_ANSWER = "We got no answer, and it isn't undone so far. Look again before trying again."

  for (const isGrouped of [false, true]) {
    test(`${isGrouped ? 'a group' : 'one'} that got no answer is not said to be left as it was by a press that never got through`, async ({ page, backend, person, network }) => {
      test.setTimeout(60_000)
      const where = { backend, person }
      const w = await world(where)
      await plan(where, w, [move(w.jobs.Dining!, 5), move(w.jobs.Dining!, 7)].slice(0, isGrouped ? 2 : 1))
      const undo = button(page, isGrouped ? 'Undo all 2' : /^Undo/)
      await open(page, LOG)
      await undo.waitFor()
      network.fail('POST', '/undo_agent_action', 'late')
      await undo.click()
      await expect(page.getByRole('alert')).toContainText(NO_ANSWER)
      network.fail('POST', '/undo_conflicts', 'refused', TRIES)
      const asked = page.waitForRequest(/undo_conflicts/)
      await undo.click()
      await asked
      await expect(undo).toBeEnabled(SLOW)
      await expect(page.getByRole('alert')).toContainText(NO_ANSWER)
      expect((await network.deliverLate()).map((a) => a.status)).toEqual([200])
      await comeBack(page)
      await expect(isGrouped ? said(page, '1 of 2 undone.') : page.getByText(/^Undone [A-Z]/)).toBeVisible()
      await expect(page.getByRole('alert')).toHaveCount(0)
    })
  }

  for (const how of ['another screen', 'a reload'] as const) {
    test(`nor is it after ${how} in between, until they sign out`, async ({ page, backend, person, network }) => {
      test.setTimeout(60_000)
      const where = { backend, person }
      const w = await world(where)
      const [id] = await plan(where, w, [move(w.jobs.Dining!, 5)])
      await open(page, LOG)
      network.fail('POST', '/undo_agent_action', 'late')
      await button(page, /^Undo/).click()
      await expect(page.getByRole('alert')).toContainText(NO_ANSWER)
      if (how === 'a reload') await page.reload()
      else {
        await page.getByRole('link', { name: 'Home' }).first().click()
        await expect(button(page, /^Undo/)).toHaveCount(0)
        await page.goBack()
      }
      await expect(button(page, /^Undo/)).toBeEnabled()
      await expect(page.getByRole('alert')).toHaveCount(0)
      network.fail('POST', '/undo_conflicts', 'refused', TRIES)
      await button(page, /^Undo/).click()
      await expect(page.getByRole('alert')).toContainText(NO_ANSWER, SLOW)
      await network.deliverLate()
      await comeBack(page)
      await expect(page.getByText(/^Undone [A-Z]/)).toBeVisible()
      await expect(page.getByRole('alert')).toHaveCount(0)

      const kept = () => page.evaluate(() => ({ ...sessionStorage }) as Record<string, string>)
      // Never among the approvals, which have the same ids.
      expect(Object.entries(await kept()).filter(([, value]) => value.includes(id!)).map(([key]) => key)).toEqual(['kept:unanswered-undos'])
      await page.goto('/settings')
      await button(page, 'Sign out').click()
      await expect(button(page, 'Continue with Google')).toBeVisible()
      expect(JSON.stringify(await kept())).not.toContain(id!)
    })
  }

  test('starts afresh when what became of it cannot be read', async ({ page, backend, person, network }) => {
    const where = { backend, person }
    const w = await world(where)
    const { who } = await connected(where, 'Helper')
    await rename(backend, who, w)
    await page.clock.install()
    await open(page, LOG)
    await button(page, /^Undo/).waitFor()
    network.fail('POST', '/undo_agent_action', 'lost')
    network.fail('GET', '/ai_suggestions', 'refused', TRIES * 20)
    await button(page, /^Undo/).click()
    // Everything it reads is tried again several times, with longer and longer waits.
    await expect(async () => {
      await page.clock.runFor(5_000)
      await expect(page.getByRole('alert').filter({ hasText: "This couldn't be loaded" })).toBeVisible({ timeout: 100 })
    }).toPass({ intervals: [50] })
    await expect(page.getByText(/Undone/)).toHaveCount(0)
  })

  test('an older direct change can still be undone', async ({ page, backend, person }) => {
    const where = { backend, person }
    const w = await world(where)
    const { who } = await connected(where, 'Helper')
    await direct(where, await rename(backend, who, w))
    await open(page, LOG)
    await expect(card(page, 'Helper')).toContainText('Changed directly ')
    await page.goto('/settings')
    await expect(row(page, 'Helper')).toContainText(/It last changed something itself on [A-Z][a-z]{2} \d/)
    await expect(row(page, 'Helper')).not.toContainText('You last approved')
    await page.goto(LOG)
    await button(page, /^Undo/).click()
    await expect(page.getByText(/^Undone /)).toBeVisible()
    expect((await w.find('Rent')).name).toBe('Rent')
  })

  test('can be done with the keyboard alone', async ({ page, backend, person }) => {
    const where = { backend, person }
    const w = await world(where)
    await plan(where, w, [move(w.jobs.Dining!, 5), change(w.jobs.Dining!, { name: 'Eating out' })])
    await updateJob(w.db, w.jobs.Dining!, { name: 'Food' }, { today: w.today })
    await open(page, LOG)
    await button(page, 'Undo all 2').focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { name: 'You have changed these since' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('radio', { name: 'Keep mine' })).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(page.getByRole('radio', { name: 'Put the old one back' })).toBeChecked()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { name: 'From Claude' })).toBeFocused()
    expect([(await w.find('Dining')).name, await w.holds('Dining')]).toEqual(['Dining', usd(200)])
  })

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`fits a screen 375 wide, whatever things are called, in ${colorScheme}`, async ({ page, backend, person }) => {
      const where = { backend, person }
      const w = await world(where)
      const long = 'Extraordinarily '.repeat(6).trim()
      const { who } = await connected(where, 'A'.repeat(80))
      const db = backend.db.client(who)
      const ids: string[] = []
      for (const c of [change(w.jobs.Rent!, { name: `${long}\u202Eabc`, target: usd(1_234_567.89) }), { type: 'add_job', name: 'x'.repeat(100), kind: 'goal' }]) {
        ids.push((await sendSuggestion(db, { kind: 'plan', group: long, reason: null, changes: [c] }, aiKey())).id)
      }
      for (const id of ids) await approve(backend.db, person, id)
      await updateJob(w.db, w.jobs.Rent!, { name: `Our ${long}`.slice(0, 100) }, { today: w.today })
      await page.setViewportSize({ width: 375, height: 720 })
      await page.emulateMedia({ colorScheme })
      await open(page, LOG)
      await expect(button(page, 'Undo all 2')).toBeVisible()
      expect([...(await faults(page)), ...(await faint(page))]).toEqual([])
      await button(page, 'Undo all 2').click()
      await expect(question(page)).toBeVisible()
      await expect(said(page, '1 of 2 undone.')).toBeVisible()
      expect([...(await faults(page)), ...(await faint(page))]).toEqual([])
    })
  }

  /** One older call that added this many purchases of a cent. */
  async function addMany({ backend, person }: Where, w: World, who: Caller, N: number): Promise<void> {
    await backend.db.owner('alter table transactions disable trigger user')
    await backend.db.owner('alter table transaction_splits disable trigger user')
    try {
      await backend.db.owner(
        `with t as (
           insert into transactions (user_id, account_id, date, amount, description, merchant, confirmed, counted)
           select $1::uuid, $2::uuid, $3::date, -1, 'Shop ' || n, 'Shop ' || n, false, true from generate_series(1, ${N}) n returning *
         ), s as (
           insert into transaction_splits (user_id, transaction_id, job_id, amount) select $1::uuid, t.id, $4::uuid, -1 from t returning *
         )
         insert into agent_actions (user_id, call_id, client_id, client_name, table_name, row_id, before, after)
         select $1::uuid, $5::uuid, $6::uuid, 'Helper', 'transactions', t.id, null::jsonb, to_jsonb(t) from t
         union all select $1::uuid, $5::uuid, $6::uuid, 'Helper', 'transaction_splits', s.id, null::jsonb, to_jsonb(s) from s`,
        [person.sub, w.accounts.Everyday!, w.today, w.jobs.Dining!, randomUUID(), who.client_id],
      )
    } finally {
      await backend.db.owner('alter table transactions enable trigger user')
      await backend.db.owner('alter table transaction_splits enable trigger user')
    }
  }

  test('showing more of a question keeps focus in it', async ({ page, backend, person }) => {
    const where = { backend, person }
    const w = await world(where)
    const { who } = await connected(where, 'Helper')
    await addMany(where, w, who, 60)
    await backend.db.owner("update transactions set merchant = 'By hand' where user_id = $1", [person.sub])
    const putBack = setRowCap(1_000)
    try {
      await open(page, LOG)
      await button(page, /^Undo/).click()
      await question(page).getByRole('button', { name: 'Show 10 more' }).click()
      await expect(question(page).getByRole('group')).toHaveCount(60)
      await expect(question(page).getByRole('group').nth(50).getByRole('radio', { name: 'Keep mine' })).toBeFocused()
    } finally {
      putBack()
    }
  })

  test('an undo asks about hundreds of things in one go, and keeps those not shown', async ({ page, backend, person }) => {
    test.setTimeout(120_000)
    const where = { backend, person }
    const w = await world(where)
    const { who } = await connected(where, 'Helper')
    // The app gives up on a request after a while, and the test database is slow at more than this.
    const N = 300
    await addMany(where, w, who, N)
    await backend.db.owner("update transactions set merchant = 'By hand' where user_id = $1", [person.sub])
    const putBack = setRowCap(1_000)
    try {
      await open(page, LOG)
      await button(page, /^Undo/).click()
      await expect(question(page).getByRole('group')).toHaveCount(50, { timeout: 30_000 })
      await expect(question(page)).toContainText('250 others not shown yet. What you have now is kept for them unless you choose otherwise.')
      await question(page).getByRole('button', { name: 'Undo', exact: true }).click()
      await expect(page.getByText('You kept all of it, so nothing was put back')).toBeVisible({ timeout: 60_000 })
      expect((await w.load()).txns).toHaveLength(N)
    } finally {
      putBack()
    }
  })

  test('one change of thousands of rows neither breaks nor freezes the page', async ({ page, backend, person }) => {
    test.setTimeout(240_000)
    const where = { backend, person }
    const w = await world(where)
    const { who } = await connected(where, 'Helper')
    const N = 5_000
    await approved(backend.db, { me: person }, [move(w.jobs.Dining!, 5)], who)
    await addMany(where, w, who, N)
    // One with things in it that no version of this app writes.
    await backend.db.owner(
      `insert into agent_actions (user_id, call_id, client_id, client_name, table_name, row_id, before, after)
       values ($1, gen_random_uuid(), $2, '', 'jobs', gen_random_uuid(), null, '{"id": "x", "name": {"a": 1}, "due_date": "infinity", "target": "much", "kind": 7}'),
         ($1, gen_random_uuid(), $2, 'Helper', 'later_table', gen_random_uuid(), null, '{"id": 5}'),
         ($1, gen_random_uuid(), $2, 'Helper', 'jobs', gen_random_uuid(), null, '{"id": "y", "name": "Odd", "due_date": "2026-99-99"}')`, [person.sub, who.client_id])
    const putBack = setRowCap(1_000)
    try {
      await signIn(page)
      await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible({ timeout: 30_000 })
      await page.goto(LOG)
      await expect(page.locator('li.card')).toHaveCount(5, { timeout: 60_000 })
      await expect(card(page, "can't show what this changed")).toHaveCount(1)
      const big = card(page, 'at Shop 1')
      await expect(big.locator('.change')).toHaveCount(5)
      await expect(card(page, 'no words for')).toHaveCount(1)
      const took = await page.evaluate(async () => {
        const more = [...document.querySelectorAll('button')].find((b) => b.textContent!.startsWith('Show 100 more'))!
        const start = performance.now()
        more.click()
        while (document.querySelectorAll('.change').length < 105) await new Promise(requestAnimationFrame)
        return performance.now() - start
      })
      expect(took).toBeLessThan(1_000)
    } finally {
      putBack()
    }
  })
})

test.describe('the export', () => {
  // The test database is one small program shared with the rest of the page, so thousands of rows take it a while.
  const save = async (page: Page, name: string) => {
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), button(page, name).click()])
    return { name: file.suggestedFilename(), text: readFileSync(await file.path(), 'utf8') }
  }

  test('has every row of all 2,500 transactions, in both files', async ({ page, backend, person }) => {
    test.setTimeout(90_000)
    const w = await world({ backend, person })
    const rows = Array.from({ length: 2_500 }, (_, i) => ({ accountId: w.accounts.Everyday!, date: w.today, amount: -1, description: '', merchant: i === 0 ? '=1+1' : `Shop ${i}` }))
    await addTxns(w.db, rows, randomUUID())
    await open(page)
    const all = await save(page, 'Download everything')
    expect(all.name).toMatch(/^garage-everything-\d{4}-\d\d-\d\d\.json$/)
    const { data, about } = JSON.parse(all.text)
    expect(Object.keys(data)).toEqual(Object.keys(EXPORTED))
    expect(data.transactions).toHaveLength(2_500)
    expect(about.contents.transactions.rows).toBe(2_500)
    await expect(page.getByText('Your file is ready')).toBeVisible()
    const csv = await save(page, 'Download transactions')
    expect(csv.name).toMatch(/\.csv$/)
    expect(csv.text.trimEnd().split('\r\n')).toHaveLength(2_501)
    expect(csv.text).toContain(",'=1+1,")
    expect(csv.text).toContain(',-0.01,-0.01,')
  })

  test('makes no file at all when any of it cannot be read', async ({ page, backend, person, network }) => {
    await world({ backend, person })
    await open(page)
    await expect(ais(page)).toContainText('No AIs')
    let files = 0
    page.on('download', () => void files++)
    network.fail('GET', '/promises', 'refused', TRIES)
    await button(page, 'Download everything').click()
    await expect(page.getByRole('alert')).toContainText('no file was made', SLOW)
    expect(files).toBe(0)
    await save(page, 'Download everything')
  })
})

test.describe('deleting the account', () => {
  const rowsOf = async (backend: Where['backend'], person: Caller) => {
    const counts = Object.keys(EXPORTED).map((t) => `(select count(*) from ${t} where user_id = $1)`)
    return Number((await backend.db.owner(`select ${counts.join(' + ')} + (select count(*) from auth.users where id = $1) as n`, [person.sub]))[0]!.n)
  }
  const type = (page: Page, word = 'delete') => page.getByLabel('Type "delete" to confirm').fill(word)
  const press = (page: Page) => button(page, 'Delete my account for good').click()

  test('takes a typed word, then removes everything, and clears this device', async ({ page, backend, person }) => {
    await world({ backend, person })
    await connected({ backend, person }, 'Helper')
    const other = await backend.db.person()
    const theirs = await world({ backend, person: other })
    backend.signInAs(person)
    await open(page)
    await page.getByRole('link', { name: 'Delete your account' }).click()
    await expect(heading(page, 'Delete your account')).toBeFocused()
    await expect(page.getByText('sam@example.test')).toBeVisible()
    await expect(button(page, 'Download everything')).toBeVisible()
    expect(await faults(page)).toEqual([])
    await press(page)
    await expect(page.getByLabel('Type "delete" to confirm')).toBeFocused()
    expect(await rowsOf(backend, person)).toBeGreaterThan(1)
    await type(page, ' Delete ')
    await press(page)
    await expect(page.getByRole('alert')).toContainText('Your account is deleted')
    await expect(button(page, 'Continue with Google')).toBeVisible()
    await expect(page).toHaveURL('/')
    expect(await rowsOf(backend, person)).toBe(0)
    expect(await page.evaluate(async () => [localStorage.length, sessionStorage.length, (await caches.keys()).length])).toEqual([0, 0, 0])
    expect((await loadLedger(theirs.db)).accounts).toHaveLength(1)
    await page.reload()
    await expect(button(page, 'Continue with Google')).toBeVisible()
  })

  test("doesn't say this device is clear when it couldn't be cleared", async ({ page, backend, person }) => {
    await world({ backend, person })
    await open(page, '/settings/delete-account')
    await page.evaluate(() => {
      caches.keys = () => Promise.reject(new Error('refused'))
    })
    await type(page)
    await press(page)
    await expect(page.getByText('Your account is deleted')).toBeVisible()
    await expect(page.getByText("This device couldn't be cleared")).toBeVisible()
    await expect(page.getByText('has been cleared')).toHaveCount(0)
    expect(await page.evaluate(() => localStorage.length)).toBe(0)
  })

  test('asks for a new sign-in first when the last one is old', async ({ page, backend, person }) => {
    await world({ backend, person })
    backend.signedInAgo(3600)
    await open(page, '/settings/delete-account')
    await type(page)
    await press(page)
    await expect(page.getByRole('alert')).toContainText('sign in with Google again')
    await expect(page.getByRole('alert')).toHaveClass(/\bnote\b/)
    expect(await rowsOf(backend, person)).toBeGreaterThan(1)
    backend.signedInAgo(0)
    await button(page, 'Sign in with Google again').click()
    await expect(heading(page, 'Delete your account')).toBeVisible()
    await type(page)
    await press(page)
    await expect(page.getByText('Your account is deleted')).toBeVisible()
  })

  test('never says deleted when it is not, and finishes when tried again', async ({ page, backend, person, network }) => {
    await world({ backend, person })
    await open(page, '/settings/delete-account')
    network.fail('POST', '/api/account-delete')
    await type(page)
    await press(page)
    await expect(page.getByRole('alert')).toContainText("couldn't confirm")
    await expect(page.getByText('Your account is deleted')).toHaveCount(0)
    network.fail('POST', '/api/account-delete', 'lost')
    await press(page)
    await expect.poll(() => rowsOf(backend, person)).toBe(0)
    await expect(page.getByRole('alert')).toContainText("couldn't confirm")
    await press(page)
    await expect(page.getByText('Your account is deleted')).toBeVisible()
  })

  test('keeps saying it is not known, when what is on screen changes meanwhile', async ({ page, backend, person, network }) => {
    await world({ backend, person })
    await open(page, '/settings/delete-account')
    network.fail('POST', '/api/account-delete', 'lost')
    await type(page)
    await press(page)
    await expect(page.getByRole('alert')).toContainText("couldn't confirm")
    // Everything loads again, and there is nothing.
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0)
    await expect(page.getByRole('alert')).toContainText("couldn't confirm")
    await page.getByRole('link', { name: 'Settings', exact: true }).click()
    await expect(page.getByText("We couldn't confirm that your account was deleted.")).toBeVisible()
    await page.getByRole('link', { name: 'Find out' }).click()
    await type(page)
    await press(page)
    await expect(page.getByText('Your account is deleted')).toBeVisible()
  })

  test('says it is not known when the answer goes missing after the screen has changed', async ({ page, backend, person, network }) => {
    await world({ backend, person })
    await open(page, '/settings/delete-account')
    const release = network.hold('/api/account-delete')
    await type(page)
    await press(page)
    await expect(button(page, 'Deleting...')).toBeVisible()
    // As if it were going already: everything loads again, and the page is drawn afresh.
    await backend.db.owner('delete from checkins where user_id = $1', [person.sub])
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0)
    await expect(page.getByRole('alert')).toHaveCount(0)
    release('dropped')
    await expect(page.getByRole('alert')).toContainText("couldn't confirm")
  })

  for (const [what, words, next] of [
    ['a refusal', 'was not deleted', 'Delete my account for good'],
    ['that a new sign-in is needed', 'sign in with Google again', 'Sign in with Google again'],
  ] as const) {
    test(`says ${what} when the answer comes after the screen has changed`, async ({ page, backend, person }) => {
      await world({ backend, person })
      await open(page, '/settings/delete-account')
      let answer!: () => void
      const held = new Promise<void>((resolve) => (answer = resolve))
      await page.route('**/api/account-delete', async (route) => {
        await held
        await route.fulfill({ status: 502, json: { error: what === 'a refusal' ? 'not_deleted' : 'sign_in_again' } })
      })
      await type(page)
      await press(page)
      await expect(button(page, 'Deleting...')).toBeVisible()
      await backend.db.owner('delete from checkins where user_id = $1', [person.sub])
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0)
      await expect(page.getByRole('alert')).toHaveCount(0)
      answer()
      await expect(page.getByRole('alert')).toContainText(words)
      await expect(button(page, next)).toBeEnabled()
      // Nothing is in doubt, so nothing follows them.
      await page.getByRole('link', { name: 'Settings', exact: true }).click()
      await expect(page.getByText("We couldn't confirm that your account was deleted.")).toHaveCount(0)
    })
  }

  test('says it is still there only when no try can be under way', async ({ page, backend, person, network }) => {
    await world({ backend, person })
    await open(page, '/settings/delete-account')
    await page.route('**/api/account-delete', (route) => route.fulfill({ status: 502, json: { error: 'not_deleted' } }))
    await type(page)
    await press(page)
    await expect(page.getByRole('alert')).toContainText('was not deleted')
    await page.unroute('**/api/account-delete')
    network.fail('POST', '/api/account-delete')
    await press(page)
    await expect(page.getByRole('alert')).toContainText("couldn't confirm")
    await page.route('**/api/account-delete', (route) => route.fulfill({ status: 502, json: { error: 'not_deleted' } }))
    await press(page)
    await expect(button(page, 'Delete my account for good')).toBeEnabled()
    await expect(page.getByRole('alert')).toContainText("couldn't confirm")
  })

  test('can be reached by someone who never finished setting up', async ({ page, backend, person }) => {
    await signIn(page)
    await page.getByRole('link', { name: 'Settings' }).click()
    await expect(heading(page, 'Settings')).toBeFocused()
    await expect(page.getByText('Your check-in day')).toHaveCount(0)
    expect(await faults(page)).toEqual([])
    await page.getByRole('link', { name: 'Delete your account' }).click()
    await type(page)
    await press(page)
    await expect(page.getByText('Your account is deleted')).toBeVisible()
    expect(await rowsOf(backend, person)).toBe(0)
  })
})

test.describe('when the money cannot be loaded', () => {
  const failing = async (where: Where & { page: Page; network: Network }) => {
    await world(where)
    const ai = await connected(where, 'Helper')
    where.network.fail('GET', '/accounts', 'refused', TRIES)
    await signIn(where.page)
    await where.page.getByRole('link', { name: 'Export, disconnect AIs or delete your account' }).click(SLOW)
    await expect(heading(where.page, 'Your account')).toBeFocused()
    return ai
  }

  test('an export, disconnecting and signing out still work', async ({ page, backend, person, network }) => {
    const { who } = await failing({ page, backend, person, network })
    await expect(page.getByRole('alert')).toContainText("Your money couldn't be loaded")
    await expect(page.getByText(/\$0|All your money|Add your accounts/)).toHaveCount(0)
    await expect(page.getByText('Can look and suggest')).toBeVisible()
    expect(await faults(page)).toEqual([])
    const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Download everything').click()])
    expect(JSON.parse(readFileSync(await file.path(), 'utf8')).data.accounts).toHaveLength(1)
    network.fail('PATCH', '/agent_grants')
    await button(page, 'Disconnect Helper').click()
    await button(page, 'Disconnect').click()
    await expect(ais(page).getByRole('alert')).toContainText("couldn't confirm")
    await button(page, 'Disconnect').click()
    await expect(ais(page).getByText('Helper is disconnected.')).toBeVisible()
    await expect(ais(page)).toContainText('No AIs are connected')
    await expect(loadLedger(backend.db.client(who))).rejects.toMatchObject({ code: 'no_access' })
    expect(backend.consents(person)).toEqual([])
    await button(page, 'Sign out').click()
    await expect(button(page, 'Continue with Google')).toBeVisible()
  })

  test('"Try again" is filled only while no form is open', async ({ page, backend, person, network }) => {
    await failing({ page, backend, person, network })
    await expect(button(page, 'Disconnect Helper')).toBeVisible()
    expect(await filled(page)).toEqual(['Try again'])
    await button(page, 'Disconnect Helper').click()
    expect(await filled(page)).toEqual(['Disconnect'])
    await button(page, 'Keep it').click()
    expect(await filled(page)).toEqual(['Try again'])
    await button(page, 'Change what Helper may do').click()
    await page.getByRole('radio', { name: /^Can look(?! and)/ }).check()
    expect(await filled(page)).toEqual([])
    await button(page, 'Save').click()
    await expect(ais(page).getByText('Helper can now only look.')).toBeVisible()
    expect(await filled(page)).toEqual(['Try again'])
  })

  /** A save from before the app was closed, that can't be found out about. */
  const inDoubt = async ({ page, person, network }: Pick<Where, 'person'> & { page: Page; network: Network }) => {
    network.fail('POST', '/settle_write', 'refused', 20)
    await page.addInitScript(([id, key]) => {
      if (Object.keys(localStorage).some((k) => k.startsWith('sb-'))) localStorage.setItem(`unsettled:${key}`, id!)
    }, [person.sub, randomUUID()])
  }

  for (const loads of [false, true]) {
    test(`an AI's access can be lowered and ended, but not raised, with a save in doubt and the money ${loads ? 'there' : 'missing'}`, async ({ page, backend, person, network }) => {
      await inDoubt({ page, person, network })
      if (loads) {
        await world({ backend, person })
        await connected({ backend, person }, 'Helper')
        await open(page)
      } else {
        await failing({ page, backend, person, network })
        await page.reload()
      }
      await expect(page.getByText("We couldn't confirm that was saved. Most changes have to wait until we know.")).toBeVisible(SLOW)
      const access = async () => (await loadAgents(backend.db.client(person))).map((a) => a.access)
      await button(page, 'Change what Helper may do').click()
      await page.getByRole('radio', { name: /^Can look(?! and)/ }).check()
      await button(page, 'Save').click()
      await expect(ais(page).getByText('Helper can now only look.')).toBeVisible()
      expect(await access()).toEqual(['read'])
      await button(page, 'Change what Helper may do').click()
      await page.getByRole('radio', { name: /^Can look and suggest/ }).check()
      await expect(button(page, 'Save')).toBeDisabled()
      await expect(ais(page).getByText('Letting it suggest has to wait')).toBeVisible()
      await button(page, 'Disconnect Helper').click()
      await button(page, 'Disconnect').click()
      await expect(ais(page).getByText('Helper is disconnected.')).toBeVisible()
      expect(await access()).toEqual([])
      // The doubt itself is untouched.
      await expect(page.getByText("We couldn't confirm that was saved. Most changes have to wait until we know.")).toBeVisible()
    })
  }

  test('so does deleting, even with an earlier save still in doubt', async ({ page, backend, person, network }) => {
    await inDoubt({ page, person, network })
    await failing({ page, backend, person, network })
    await page.reload()
    await page.getByRole('link', { name: 'Delete your account' }).click()
    await expect(heading(page, 'Delete your account')).toBeVisible()
    await page.getByLabel('Type "delete" to confirm').fill('delete')
    await button(page, 'Delete my account for good').click()
    await expect(page.getByText('Your account is deleted')).toBeVisible()
    expect(await backend.db.owner('select from auth.users where id = $1', [person.sub])).toEqual([])
  })
})

test.describe('the consent page', () => {
  const app = (over: Partial<FakeClient> = {}): FakeClient => ({ id: randomUUID(), name: 'Helper', backTo: `${CLIENT_URL}/cb`, ...over })
  const visit = async (page: Page, id: string) => {
    await page.goto(`/oauth/consent?authorization_id=${id}`)
    await button(page, 'Continue with Google').click()
  }
  const back = (page: Page) => expect(page.getByRole('heading', { name: 'Back at the app' })).toBeVisible()
  const access = async ({ backend, person }: Where) => (await loadAgents(backend.db.client(person))).map((a) => [a.name, a.access])

  test('only lets an app look, unless more is chosen', async ({ page, backend, person }, info) => {
    const id = backend.askToConnect(app())
    await visit(page, id)
    await expect(page.getByText('An app calling itself Helper')).toBeVisible()
    await expect(page.getByText('sam@example.test')).toBeVisible()
    await expect(page.getByText('ai.test', { exact: true })).toBeVisible()
    await expect(page.getByText(/can't change your money by itself, move real money, finish a check-in/)).toBeVisible()
    await expect(page.getByText(/name, picture and email address/)).toBeVisible()
    await expect(page.getByText(/promises, rules and imports, .+ the log of what you approved from it/)).toBeVisible()
    await expect(page.getByText(/ends that access too/)).toBeVisible()
    await expect(page.getByText("What it suggests is kept here until you delete your account, without its changes if you decline it. Disconnecting it or deleting something here doesn't delete what that company already has.")).toBeVisible()
    await expect(page.getByText(/changes to jobs that are there.*you can undo it afterwards, though something you have used or changed since may have to stay/)).toBeVisible()
    await expect(page.getByRole('radio', { name: /^Can look/ }).first()).toBeChecked()
    expect(await faults(page)).toEqual([])
    await expect(page.locator('main .card')).toHaveCount(2)
    expect(await filled(page)).toEqual(['Let it look'])
    expect(await panelWidths(page)).toEqual([info.project.name === 'desktop' ? 720 : 362])
    await page.reload()
    await expect(page.getByRole('radio', { name: /^Can look/ }).first()).toBeChecked()
    expect(backend.answerTo(id)).toBeNull()
    expect(await access({ backend, person })).toEqual([])
    await button(page, 'Let it look').click()
    await back(page)
    expect(page.url()).toBe(`${CLIENT_URL}/cb?code=1`)
    expect(await access({ backend, person })).toEqual([['Helper', 'read']])
    // Gone back to, it is over, and says so.
    await page.goto(`/oauth/consent?authorization_id=${id}`)
    await expect(page.getByRole('alert')).toContainText('already been answered')
    await expect(page.getByText(/nothing has been/i)).toHaveCount(0)
    await page.getByRole('link', { name: 'Open Settings' }).click()
    await expect(row(page, 'Helper')).toContainText('Can look')
  })

  test('gives more when that is chosen, and nothing when turned down', async ({ page, backend, person }) => {
    await visit(page, backend.askToConnect(app()))
    await page.getByRole('radio', { name: /^Can look and suggest/ }).check()
    await button(page, 'Let it look and suggest').click()
    await back(page)
    expect(await access({ backend, person })).toEqual([['Helper', 'suggest']])
    const id = backend.askToConnect(app({ name: 'Other' }))
    await page.goto(`/oauth/consent?authorization_id=${id}`)
    await button(page, "Don't connect").click()
    await back(page)
    expect(backend.answerTo(id)).toBe('deny')
    expect(await access({ backend, person })).toEqual([['Helper', 'suggest']])
  })

  for (const how of ['refused', 'lost'] as const) {
    test(`leaves no access when the approval is ${how}`, async ({ page, backend, person, network }) => {
      await visit(page, backend.askToConnect(app()))
      await expect(button(page, 'Let it look')).toBeVisible()
      network.fail('POST', '/consent', how)
      await button(page, 'Let it look').click()
      await expect(page.getByRole('alert')).toContainText('has no access')
      expect(await access({ backend, person })).toEqual([])
    })
  }

  test('gets someone out of a yes whose answer was lost', async ({ page, backend, person, network }) => {
    const client = app()
    await visit(page, backend.askToConnect(client))
    await expect(button(page, 'Let it look')).toBeVisible()
    network.fail('POST', '/consent', 'lost')
    await button(page, 'Let it look').click()
    await expect(page.getByRole('alert')).toContainText('Finish disconnecting')
    await page.goto(`/oauth/consent?authorization_id=${backend.askToConnect(client)}`)
    await expect(page.getByText(/"Finish disconnecting"/)).toBeVisible()
    await page.getByRole('link', { name: 'Open Settings' }).click()
    await button(page, 'Finish disconnecting Helper').click()
    await expect(ais(page).getByText('Helper can no longer sign in.')).toBeVisible()
    await page.goto(`/oauth/consent?authorization_id=${backend.askToConnect(client)}`)
    await button(page, 'Let it look').click()
    await back(page)
    expect(await access({ backend, person })).toEqual([['Helper', 'read']])
  })

  test('names an app on this device as one, and is not left waiting for it', async ({ page, backend, person }) => {
    await visit(page, backend.askToConnect(app({ backTo: 'evilapp://claude.ai/cb' })))
    await expect(page.getByText('an app on this device (evilapp:)')).toBeVisible()
    await expect(page.getByText('claude.ai', { exact: true })).toHaveCount(0)
    await button(page, 'Let it look').click()
    await expect(page.getByText('You let Helper look.')).toBeVisible()
    await expect(page.getByText('One moment...')).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Go to the app' })).toHaveAttribute('href', 'evilapp://claude.ai/cb?code=1')
    expect(await faults(page)).toEqual([])
    expect(await access({ backend, person })).toEqual([['Helper', 'read']])
  })

  test('works again when Google is left with Back', async ({ page }) => {
    // An answer that leaves the page where it is, still waiting.
    await page.route('**/authorize?**', (route) => route.fulfill({ status: 204 }))
    for (const address of [`/oauth/consent?authorization_id=${randomUUID()}`, '/']) {
      await page.goto(address)
      await button(page, 'Continue with Google').click()
      await expect(button(page, 'Continue with Google')).toBeDisabled()
      await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
      await expect(button(page, 'Continue with Google')).toBeEnabled()
    }
  })

  test('does not send a returning app on by itself', async ({ page, backend, person }) => {
    const client = app()
    await visit(page, backend.askToConnect(client))
    await button(page, 'Let it look').click()
    await back(page)
    await page.goto(`/oauth/consent?authorization_id=${backend.askToConnect(client)}`)
    await expect(page.getByText('An app you said yes to before')).toBeVisible()
    await expect(page.getByText('ai.test', { exact: true })).toBeVisible()
    expect(await faults(page)).toEqual([])
    await button(page, 'Continue').click()
    await back(page)
    expect(await access({ backend, person })).toEqual([['Helper', 'read']])
  })

  test('has plain words for a bad or missing request, whatever the address says', async ({ page }) => {
    const spoof = '#error=access_denied&error_description=Call+555-0100+to+unlock'
    for (const query of ['', '?authorization_id=../admin', '?authorization_id=']) {
      await page.goto(`/oauth/consent${query}${spoof}`)
      await expect(page.getByRole('alert')).toContainText('This link is incomplete')
    }
    await page.goto(`/oauth/consent?authorization_id=${randomUUID()}${spoof}`)
    await expect(page.getByRole('alert')).toContainText("Google sign-in didn't finish")
    await expect(page.getByText('555')).toHaveCount(0)
    await button(page, 'Continue with Google').click()
    await expect(page.getByRole('alert')).toContainText('already been answered')
  })

  test('copes with a hostile name', async ({ page, backend }) => {
    await visit(page, backend.askToConnect(app({ name: `<b>${APP}</b> Security\u202E${'W'.repeat(400)}`, backTo: `someapp://${'a'.repeat(200)}` })))
    await expect(page.getByText(`<b>${APP}</b> Security`)).toBeVisible()
    expect(await faults(page)).toEqual([])
  })
})

test.describe('signing up', () => {
  test('is kindly refused to someone not on the list, until they are', async ({ page, backend }) => {
    const email = `new-${randomUUID()}@example.test`
    backend.signUpAs(email)
    await signIn(page)
    await expect(page.getByRole('alert')).toContainText("isn't open to new people yet")
    await backend.db.owner('insert into private.signup_allowlist (email) values ($1)', [email.toUpperCase()])
    await button(page, 'Continue with Google').click()
    await expect(page.getByLabel('What kind of account is it?')).toBeVisible()
  })

  test('shows nothing an address says about a failed sign-in', async ({ page }) => {
    await page.goto('/#error=access_denied&error_description=Call+555-0100+to+unlock')
    await expect(page.getByRole('alert')).toContainText("Google sign-in didn't finish")
    await expect(page.getByText('555')).toHaveCount(0)
  })
})

test('privacy and terms are public, marked as drafts, and linked from everywhere', async ({ page, backend, person }, info) => {
  await page.goto('/')
  for (const [link, title] of [['Privacy policy', 'Privacy policy'], ['Terms', 'Terms']] as const) {
    await page.goto('/')
    await page.getByRole('link', { name: link }).click()
    await expect(heading(page, title)).toBeVisible()
    await expect(page.getByText('Draft, not yet reviewed')).toBeVisible()
    expect(await faults(page)).toEqual([])
    const { width } = (await page.locator('main.legal').boundingBox())!
    expect(Math.round(width)).toBe(info.project.name === 'desktop' ? 720 : 390)
  }
  await page.goto('/oauth/consent')
  await expect(page.getByRole('link', { name: 'Privacy policy' })).toBeVisible()
  await world({ backend, person })
  await open(page)
  await expect(page.getByRole('link', { name: 'Terms' })).toBeVisible()
})

test('the built site does not know the service key', async () => {
  const files = readdirSync('test-results/site', { recursive: true, encoding: 'utf8' }).filter((f) => /\.(js|html|css|webmanifest)$/.test(f))
  expect(files.length).toBeGreaterThan(2)
  for (const file of files) {
    const text = readFileSync(`test-results/site/${file}`, 'utf8')
    expect(text, file).not.toMatch(/SERVICE_KEY|SERVICE_ROLE|service_role|sb_secret_\w/)
    expect(text, file).not.toContain(SERVICE_KEY)
  }
})
