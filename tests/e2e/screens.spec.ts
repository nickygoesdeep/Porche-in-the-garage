import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { fingerprinter } from '../../core/src/dedupe.js'
import { sendSuggestion } from '../../data/aiSuggestions.js'
import { setRule } from '../../data/rules.js'
import { importTxns } from '../../data/writes.js'
import { aiKey } from '../db/approved.js'
import { DAY0, test, type Clock } from './clock.js'
import { faint, faults, filled, setTextSize } from './faults.js'
import { addAccount, CLIENT_URL, expect, heading, signIn } from './fixtures.js'
import { connected, screensOf, usd, World, type Where } from './world.js'

/** Someone with something on every screen, and a check-in due. */
async function world(where: Where): Promise<World> {
  const w = new World(where)
  w.today = DAY0
  await w.account('Everyday', 'checking', usd(12345.67))
  await w.account('Visa Signature Rewards', 'card', usd(-2000), usd(1500))
  await w.account('Car loan', 'loan', usd(-9000))
  await w.job('Rent or mortgage', 'bill', { target: usd(1400), dueDate: '2027-01-20', repeat: 'monthly' }, usd(700))
  await w.job('Groceries', 'spending', { target: usd(480) }, usd(300))
  await w.job('Emergency fund', 'goal', { target: usd(10000) }, usd(2500))
  await w.spend('Groceries', usd(340))
  await w.spend(null, usd(12))
  await setRule(w.db, { merchant: 'Shop', jobId: w.jobs.Groceries! })
  const everyday = w.accounts.Everyday!
  const row = { date: DAY0, amount: -usd(5), description: 'Bakery', merchant: 'Bakery', fingerprint: fingerprinter(everyday)(DAY0, -usd(5), 'Bakery') }
  const map = { date: 'Date', description: 'Description', amount: 'Amount', dateFormat: 'MDY', flipSign: false } as const
  await importTxns(w.db, everyday, [row], map, randomUUID())
  const { who } = await connected(where, 'Helper')
  for (const [description, dollars] of [['Corner Cafe', 12.5], ['Bakery', 4.25]] as const) {
    const purchase = { type: 'add_transaction', account_id: everyday, date: DAY0, amount: -usd(dollars), description, job_id: w.jobs.Groceries! }
    await sendSuggestion(where.backend.db.client(who), { kind: 'purchases', group: null, reason: null, changes: [purchase] }, aiKey())
  }
  await w.ready()
  return w
}

const open = async (page: Page) => {
  await signIn(page)
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
}
/** The screen is there, and so is what it loads by itself. */
async function ready(page: Page) {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByText('Loading...')).toHaveCount(0)
}
/** Every main screen in turn, once it has something on it. */
async function visit(page: Page, w: World, look: (path: string) => Promise<void>) {
  for (const path of screensOf(w, (await w.load()).txns[0]!.id)) {
    await page.goto(path)
    await ready(page)
    await look(path)
  }
}
const noFaults = async (page: Page, w: World) => {
  const all: Record<string, string[]> = {}
  await open(page)
  await visit(page, w, async (path) => {
    const found = await faults(page)
    if (found.length > 0) all[path] = found
  })
  expect(all).toEqual({})
}

test('every main screen can be read in the dark', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-10T18:00:00Z', w)
  await page.emulateMedia({ colorScheme: 'dark' })
  const all: Record<string, string[]> = {}
  await open(page)
  await visit(page, w, async (path) => {
    const found = [...(await faults(page)), ...(await faint(page))]
    if (found.length > 0) all[path] = found
  })
  expect(all).toEqual({})
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(18, 22, 21)')
})

test('every main screen fits a screen 320 wide', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-10T18:00:00Z', w)
  await page.setViewportSize({ width: 320, height: 640 })
  await noFaults(page, w)
})

test('every main screen fits, and grows, when the browser is set to text twice the size', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-10T18:00:00Z', w)
  const browser = await page.context().newCDPSession(page)
  await browser.send('Page.setFontSizes', { fontSizes: { standard: 32 } })
  await noFaults(page, w)
  expect(await page.evaluate(() => getComputedStyle(document.body).fontSize)).toBe('32px')
})

test('words are not cut in two on a wide screen with text twice the size either', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-10T18:00:00Z', w)
  const browser = await page.context().newCDPSession(page)
  await browser.send('Page.setFontSizes', { fontSizes: { standard: 32 } })
  // Wide enough for the job rows on Home beside the side column, at this size of text too.
  await page.setViewportSize({ width: 1800, height: 900 })
  await noFaults(page, w)
})

test('the job rows on Home cut no word in two at the narrowest they are shown', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-10T18:00:00Z', w)
  await page.setViewportSize({ width: 900, height: 800 })
  await noFaults(page, w)
})

type Look = (what: string) => Promise<void>

/** Runs once for each width and size of text, in one browser, and gathers what is wrong with every screen it looks at. */
function atEverySize(title: string, run: (look: Look, where: Where & { page: Page; clock: Clock }) => Promise<void>) {
  for (const width of [320, 390, 900, 1280]) {
    for (const text of [16, 32] as const) {
      test(`${title} ${width} wide with text at ${text}, in light and dark`, async ({ page, backend, person, clock }, info) => {
        test.skip((width < 900 ? 'phone' : 'desktop') !== info.project.name, 'Each width once, on the kind of device it belongs to.')
        test.setTimeout(120_000)
        await page.setViewportSize({ width, height: 844 })
        await setTextSize(page, text)
        const all: Record<string, string[]> = {}
        const look: Look = async (what) => {
          const found = await faults(page)
          for (const colorScheme of ['light', 'dark'] as const) {
            await page.emulateMedia({ colorScheme })
            found.push(...(await faint(page)).map((f) => `${colorScheme}: ${f}`))
          }
          const strong = await filled(page)
          if (strong.length > 1) found.push(`more than one filled button: ${strong.join(', ')}`)
          if (found.length > 0) all[what] = found
        }
        await run(look, { page, backend, person, clock })
        expect(all).toEqual({})
      })
    }
  }
}

atEverySize('every screen can be read', async (look, { page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-10T18:00:00Z', w)
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible()
  await look('the front page')
  await open(page)
  await page.goto('/suggestions')
  const approve = page.getByRole('button', { name: /^Approve(?! all)/ })
  await expect(approve).toHaveCount(2)
  await approve.first().click()
  await expect(approve).toHaveCount(1)
  await visit(page, w, look)

  await page.goto(`/oauth/consent?authorization_id=${backend.askToConnect({ id: randomUUID(), name: 'Other', backTo: `${CLIENT_URL}/cb` })}`)
  await expect(page.getByText('What may it do?')).toBeVisible()
  await look('consent')

  await page.goto('/check-in')
  const steps = ['Catch up with your bank', 'Things to check', 'Cover overspending', 'Give your money jobs', "This week's promise"]
  for (const step of steps) {
    await expect(heading(page, step)).toBeVisible()
    await look(`check-in: ${step}`)
    const none = page.getByRole('radio', { name: 'No promise this week' })
    if (step === steps.at(-1)) {
      await none.check()
      await look(`check-in: ${step}, none chosen`)
    }
    await page.locator('.end .button').first().click()
  }
  await expect(heading(page, 'Your check-in is done')).toBeVisible()
  await look('check-in: done')
})

atEverySize('every step of setup can be read', async (look, { page }) => {
  const steps = page.locator('.end .button').first()
  await signIn(page)
  await expect(heading(page, 'Add your accounts')).toBeVisible()
  await look('accounts, with none')
  await addAccount(page, 'Checking', 'Everyday', '1,234,567.89')
  await look('accounts')
  await page.goto('/settings')
  await ready(page)
  await look('Settings')
  await page.goto('/')
  await steps.click()
  await expect(heading(page, 'Pick some jobs')).toBeVisible()
  await look('jobs')
  for (const name of ['Rent or mortgage', 'Emergency fund']) await page.getByRole('checkbox', { name }).check()
  await page.getByRole('button', { name: 'Add your own' }).click()
  await expect(page.getByRole('button', { name: 'Add job' })).toBeVisible()
  await look('jobs, with every form open')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await steps.click()
  await expect(heading(page, 'Give your money jobs')).toBeVisible()
  await look('giving')
  await steps.click()
  await expect(heading(page, 'Pick your check-in day')).toBeVisible()
  await look('the day')
})

test('nothing moves on any main screen for someone who asked for less motion', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-10T18:00:00Z', w)
  const moving = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('*')].flatMap((e) => {
        const { transitionDuration, animationName, animationDuration, scrollBehavior } = getComputedStyle(e)
        const lasts = (durations: string) => durations.split(',').some((d) => parseFloat(d) > 0)
        return lasts(transitionDuration) || (animationName !== 'none' && lasts(animationDuration)) || scrollBehavior === 'smooth' ? [e.className.toString()] : []
      }),
    )
  await open(page)
  await expect(page.locator('.block').first()).toBeVisible()
  // So that the test would notice.
  expect(await moving()).not.toEqual([])
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await visit(page, w, async (path) => expect(await moving(), path).toEqual([]))
})

test('a choice too long for its box can be read whole under it', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await w.job('Emergency fund for the whole of my family', 'goal', { target: usd(10000) }, usd(6200))
  await clock.to('2027-01-10T18:00:00Z', w)
  await page.setViewportSize({ width: 320, height: 640 })
  const browser = await page.context().newCDPSession(page)
  await browser.send('Page.setFontSizes', { fontSizes: { standard: 32 } })
  await open(page)
  await page.goto('/give')
  const from = page.getByLabel('From', { exact: true })
  const whole = page.locator('.field', { has: from }).locator('.hint')
  await from.selectOption({ label: 'Emergency fund for the whole of my family ($6,200)' })
  await expect(whole).toBeVisible()
  await expect(whole).toHaveText('Emergency fund for the whole of my family ($6,200)')
  await browser.send('Page.setFontSizes', { fontSizes: { standard: 16 } })
  await page.setViewportSize({ width: 1280, height: 844 })
  await from.selectOption('free')
  await expect(whole).toHaveCount(0)
})
