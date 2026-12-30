import type { Page } from '@playwright/test'
import { loadLedger } from '../../data/loadLedger.js'
import type { Caller } from '../db/harness.js'
import type { FakeBackend } from './fakeBackend.js'
import { addAccount, expect, giveAll, heading, signIn, test, type Network } from './fixtures.js'
import { usd, World, type Where } from './world.js'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const google = (page: Page) => button(page, 'Continue with Google')
const starter = (page: Page, name: string) => page.getByRole('checkbox', { name, exact: true })
const amountOf = (page: Page, name: string) => page.getByRole('group', { name, exact: true }).getByRole('textbox').first()
const keptHere = (page: Page) => page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('kept:')))

const STEPS = ['Add your accounts', 'Pick some jobs', 'Give every dollar a job', 'Pick your check-in day'] as const

/** At the jobs step with Groceries picked for $480 and a job of their own half typed. */
async function pickJobs(page: Page) {
  await signIn(page)
  await addAccount(page, 'Checking', 'Everyday', '3000')
  await button(page, 'Continue').click()
  await expect(heading(page, STEPS[1])).toBeFocused()
  await starter(page, 'Groceries').check()
  await amountOf(page, 'Groceries').fill('480')
  await button(page, 'Add your own').click()
  await page.getByLabel('Name', { exact: true }).fill('Haircuts')
}
async function expectPicked(page: Page) {
  await expect(heading(page, STEPS[1])).toBeVisible()
  await expect(page.getByText('Step 2 of 4')).toBeVisible()
  await expect(starter(page, 'Groceries')).toBeChecked()
  await expect(amountOf(page, 'Groceries')).toHaveValue('480')
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Haircuts')
}

test.describe('what is picked in setup', () => {
  test('is still there after Back, a reload and a visit to Settings, and is gone once setup is finished', async ({ page, backend, person }) => {
    await pickJobs(page)
    await button(page, 'Back').click()
    await expect(heading(page, STEPS[0])).toBeFocused()
    await button(page, 'Continue').click()
    await expectPicked(page)
    await page.reload()
    await expectPicked(page)
    await page.getByRole('link', { name: 'Settings' }).click()
    await expect(heading(page, 'Settings')).toBeVisible()
    await page.goBack()
    await expectPicked(page)

    // Still not added, so it is asked about after a reload too.
    await button(page, 'Continue').click()
    await expect(page.getByRole('alert')).toContainText("There's a job still in the form")
    await button(page, 'Continue without it').click()
    await expect(heading(page, STEPS[2])).toBeFocused()
    expect((await loadLedger(backend.db.client(person))).jobs).toMatchObject([{ name: 'Groceries', target: usd(480) }])
    await giveAll(page, 'Groceries')
    await button(page, 'Continue').click()
    await button(page, 'Finish setup').click()
    await expect(heading(page, 'All your money has a job')).toBeVisible()
    await expect.poll(() => keptHere(page)).toEqual([])
  })

  test('goes when they sign out, and is never given to whoever signs in next', async ({ page, backend }) => {
    await pickJobs(page)
    expect(await keptHere(page)).toHaveLength(1)
    await button(page, 'Sign out').click()
    await expect(google(page)).toBeVisible()
    expect(await page.evaluate(() => sessionStorage.length + localStorage.length)).toBe(0)

    await google(page).click()
    await button(page, 'Continue').click()
    await starter(page, 'Groceries').check()
    // This time the session disappears without a sign-out, so what was picked is still in the tab.
    await page.evaluate(() => {
      for (const key of Object.keys(localStorage)) if (key.startsWith('sb-')) localStorage.removeItem(key)
    })
    expect(await keptHere(page)).toHaveLength(1)
    backend.signInAs(await backend.db.person())
    await signIn(page)
    await expect(heading(page, STEPS[0])).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Everyday' })).toHaveCount(0)
    await addAccount(page, 'Checking', 'Mine', '10')
    await button(page, 'Continue').click()
    await expect(starter(page, 'Groceries')).not.toBeChecked()
    await expect(button(page, 'Add your own')).toBeVisible()
  })
})

test("the browser's Back and Forward go through the steps of setup", async ({ page }) => {
  await signIn(page)
  await addAccount(page, 'Checking', 'Everyday', '3000')
  await button(page, 'Continue').click()
  await starter(page, 'Groceries').check()
  await button(page, 'Continue').click()
  await expect(heading(page, STEPS[2])).toBeFocused()
  await page.goBack()
  await expect(heading(page, STEPS[1])).toBeFocused()
  await page.goBack()
  await expect(heading(page, STEPS[0])).toBeFocused()
  await page.goForward()
  await expect(heading(page, STEPS[1])).toBeFocused()
  // The Back on the page is the same Back, so it leaves nothing extra behind it.
  await button(page, 'Back').click()
  await expect(heading(page, STEPS[0])).toBeFocused()
  // With no account left, there is nothing to go forward to.
  await button(page, 'Remove Everyday').click()
  await expect(page.getByRole('heading', { name: 'Everyday' })).toHaveCount(0)
  await page.goForward()
  await expect(heading(page, STEPS[0])).toBeVisible()
  // Adding one again doesn't move on by itself, and the way on and back still work.
  await addAccount(page, 'Checking', 'Savings', '200')
  await expect(heading(page, STEPS[0])).toBeVisible()
  await expect(page.getByText('Step 1 of 4')).toBeVisible()
  await button(page, 'Continue').click()
  await expect(heading(page, STEPS[1])).toBeFocused()
  await page.goBack()
  await expect(heading(page, STEPS[0])).toBeFocused()
})

test.describe('leaving the jobs step of setup while its jobs are being saved', () => {
  async function continueSlowly(page: Page, network: Network) {
    await pickJobs(page)
    await button(page, 'Close Your own job').or(button(page, 'Cancel')).first().click()
    const release = network.hold('/jobs')
    await button(page, 'Continue').click()
    await expect(button(page, 'Saving...')).toBeVisible()
    return release
  }
  const saved = async (backend: FakeBackend, person: Caller) => (await loadLedger(backend.db.client(person))).jobs.map((j) => j.name)

  test('by going back stays there, with what is typed meanwhile', async ({ page, backend, person, network }) => {
    const release = await continueSlowly(page, network)
    await page.goBack()
    await expect(heading(page, STEPS[0])).toBeFocused()
    await button(page, 'Add another account').click()
    await page.getByLabel('Name', { exact: true }).fill('Holiday savings')
    release('sent')
    await expect.poll(() => saved(backend, person)).toEqual(['Groceries'])
    await expect(button(page, 'Remove Everyday')).toBeEnabled()
    await expect(heading(page, STEPS[0])).toBeVisible()
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Holiday savings')
  })

  test('and coming back to it keeps what is picked meanwhile', async ({ page, backend, person, network }) => {
    const release = await continueSlowly(page, network)
    await page.goBack()
    await expect(heading(page, STEPS[0])).toBeFocused()
    await page.goForward()
    await expect(heading(page, STEPS[1])).toBeFocused()
    await starter(page, 'Emergency fund').check()
    release('sent')
    await expect.poll(() => saved(backend, person)).toEqual(['Groceries'])
    await expect(button(page, 'Remove Groceries')).toBeEnabled()
    await expect(heading(page, STEPS[1])).toBeVisible()
    await expect(starter(page, 'Emergency fund')).toBeChecked()
  })

  test('for Settings stays there', async ({ page, backend, person, network }) => {
    const release = await continueSlowly(page, network)
    await page.getByRole('link', { name: 'Settings' }).click()
    release('sent')
    await expect.poll(() => saved(backend, person)).toEqual(['Groceries'])
    // Long enough for the page to hear that, and to move on if it was going to.
    await page.waitForTimeout(500)
    await expect(heading(page, 'Settings')).toBeVisible()
    await page.goBack()
    await expect(heading(page, STEPS[1])).toBeVisible()
    await expect(button(page, 'Remove Groceries')).toBeVisible()
  })
})

async function world(where: Where) {
  const w = new World(where)
  await w.account('Everyday', 'checking', usd(3000))
  await w.job('Groceries', 'spending')
  await w.ready()
  return w
}

test('finishing setup leaves someone who went to Settings meanwhile where they are', async ({ page, network }) => {
  await signIn(page)
  await addAccount(page, 'Checking', 'Everyday', '3000')
  await button(page, 'Continue').click()
  await button(page, 'Continue').click()
  await button(page, 'Leave $3,000 for later').click()
  const release = network.hold('/rpc/finish_checkin')
  await button(page, 'Finish setup').click()
  await page.getByRole('link', { name: 'Settings' }).click()
  await expect(heading(page, 'Settings')).toBeVisible()
  release('sent')
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  await page.waitForTimeout(300)
  await expect(page).toHaveURL('/settings')
})

test('deleting a transaction leaves someone who went elsewhere meanwhile where they are', async ({ page, backend, person, network }) => {
  const w = await world({ backend, person })
  await w.spend('Groceries', usd(20))
  await signIn(page)
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  await page.goto(`/activity/${(await w.load()).txns[0]!.id}`)
  await button(page, 'Delete').click()
  const release = network.hold('/transactions', 'DELETE')
  await button(page, 'Delete it').click()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Accounts' }).click()
  release('sent')
  await expect.poll(async () => (await w.load()).txns).toEqual([])
  await page.waitForTimeout(500)
  await expect(page).toHaveURL('/accounts')
})

test.describe('signing in from a screen', () => {
  test('comes back to it', async ({ page, backend, person }) => {
    const w = await world({ backend, person })
    for (const [path, title] of [['/accounts', 'Accounts'], [`/jobs/${w.jobs.Groceries!}`, 'Groceries']] as const) {
      await page.goto(path)
      await google(page).click()
      await expect(heading(page, title)).toBeVisible()
      await expect(page).toHaveURL(path)
      await page.goto('/settings')
      await button(page, 'Sign out').click()
      await expect(google(page)).toBeVisible()
      // Whoever is next starts from Home.
      await expect(page).toHaveURL('/')
    }
    await page.goto('/check-in')
    await google(page).click()
    await expect(page).toHaveURL('/check-in')
  })

  test('is only ever one of our own, with nothing else from the address', async ({ page, backend, person }) => {
    await world({ backend, person })
    const asked: string[] = []
    page.on('request', (r) => {
      const back = new URL(r.url()).searchParams.get('redirect_to')
      if (back) asked.push(back)
    })
    for (const path of ['/nowhere', '/accounts/../../x', '/?next=https://elsewhere.test', '//elsewhere.test/accounts'.replace('//', '/%2F'), '/accounts?next=https://elsewhere.test#x']) {
      await page.goto(path)
      await google(page).click()
      await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
      await page.goto('/settings')
      await button(page, 'Sign out').click()
      await expect(google(page)).toBeVisible()
    }
    const site = new URL(page.url()).origin
    expect(asked).toEqual([...Array(4).fill(`${site}/`), `${site}/accounts`])
  })
})

test.describe('a session that ends while the app is open', () => {
  const ENDED = 'You were signed out. Sign in to carry on.'
  const endSession = (page: Page) =>
    page.evaluate(() => {
      const key = Object.keys(localStorage).find((k) => k.endsWith('-auth-token'))!
      localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), expires_at: 1, refresh_token: 'gone' }))
      window.dispatchEvent(new Event('online'))
    })

  test('says so, and why nothing is shown, and signing in carries on', async ({ page, backend, person }) => {
    await world({ backend, person })
    await signIn(page)
    await page.getByRole('link', { name: 'Accounts' }).click()
    await expect(heading(page, 'Accounts')).toBeVisible()
    await endSession(page)
    await expect(page.getByRole('alert')).toContainText(ENDED)
    await expect(page.getByRole('alert')).toContainText('Nothing is shown until you do')
    await expect(page.getByText('Everyday')).toHaveCount(0)
    await google(page).click()
    await expect(heading(page, 'Accounts')).toBeVisible()
  })

  test('says so on opening the app after it ended too, but only once', async ({ page, backend, person }) => {
    await world({ backend, person })
    await signIn(page)
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
    await page.evaluate(() => {
      const key = Object.keys(localStorage).find((k) => k.endsWith('-auth-token'))!
      localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), expires_at: 1, refresh_token: 'gone' }))
    })
    await page.reload()
    await expect(page.getByRole('alert')).toContainText(ENDED)
    await page.reload()
    await expect(google(page)).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test('is not said in their other tabs when they sign out themselves, and those go Home', async ({ page, backend, person }) => {
    await world({ backend, person })
    await signIn(page)
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
    const other = await page.context().newPage()
    await other.goto('/accounts')
    await expect(heading(other, 'Accounts')).toBeVisible()
    await page.goto('/settings')
    await button(page, 'Sign out').click()
    for (const tab of [page, other]) {
      await expect(google(tab)).toBeVisible()
      await expect(tab.getByRole('alert')).toHaveCount(0)
      await expect(tab).toHaveURL('/')
      expect(await tab.evaluate(() => sessionStorage.length + localStorage.length)).toBe(0)
    }
    // One that ends by itself later is still explained there.
    await google(other).click()
    await other.getByRole('link', { name: 'Accounts' }).click()
    await endSession(other)
    await expect(other.getByRole('alert')).toContainText(ENDED)
  })

  test('is not said to someone who signs out themselves', async ({ page, backend, person }) => {
    await world({ backend, person })
    await signIn(page)
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
    await page.goto('/settings')
    await button(page, 'Sign out').click()
    await expect(google(page)).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
  })
})
