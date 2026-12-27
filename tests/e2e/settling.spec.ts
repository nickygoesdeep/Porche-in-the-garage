import type { Page } from '@playwright/test'
import { todayIn } from '../../core/src/dates.js'
import { accountBalance, jobAvailable, summary } from '../../core/src/ledger.js'
import type { Cents, Ledger } from '../../core/src/types.js'
import { loadLedger } from '../../data/loadLedger.js'
import { loadCheckins, loadProfile } from '../../data/profile.js'
import { addTxns } from '../../data/writes.js'
import type { FakeBackend } from './fakeBackend.js'
import { addAccount, expect, finishSetup, giveAll, heading, signIn, test, type Network } from './fixtures.js'

// What happens when the app never hears whether something was saved.

type Person = Parameters<FakeBackend['db']['client']>[0]
type Where = { page: Page; backend: FakeBackend; person: Person; network: Network }

const NOT_SAVED = 'Nothing was saved'
const UNKNOWN = "couldn't confirm that was saved"
const today = () => todayIn('America/Chicago', new Date())
const ledgerOf = ({ backend, person }: Pick<Where, 'backend' | 'person'>): Promise<Ledger> => loadLedger(backend.db.client(person))
const cardOf = (page: Page, name: string) =>
  page.getByRole('listitem').filter({ has: page.getByRole('heading', { name, exact: true }) })
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const checkAgain = (page: Page) => page.getByRole('status').getByRole('button', { name: 'Check again' })
const unsettled = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('unsettled')))

async function reachJobs(page: Page) {
  await signIn(page)
  await addAccount(page, 'Checking', 'Everyday', '3000')
  await button(page, 'Continue').click()
  await expect(heading(page, 'Pick some jobs')).toBeVisible()
}

async function reachMoney(page: Page) {
  await reachJobs(page)
  for (const [name, amount] of [['Groceries', '480'], ['Dining', '150'], ['Gas and transport', '120']] as const) {
    const box = page.getByRole('checkbox', { name })
    await box.check()
    await page.getByRole('listitem').filter({ has: box }).getByLabel(/^How much/).fill(amount)
  }
  await button(page, 'Continue').click()
  await expect(button(page, /^Give \$/)).toHaveCount(3)
}

/** Groceries holds $480 and $2,520 is free. */
async function giveGroceries(page: Page) {
  await reachMoney(page)
  await button(page, /^Give \$480 to Groceries/).click()
  await expect(page.getByText('$2,520 has no job yet')).toBeVisible()
}

async function groceriesToDining(page: Page) {
  await page.getByLabel('From', { exact: true }).selectOption({ label: 'Groceries ($480)' })
  await giveAll(page, 'Dining')
}

const inJob = (l: Ledger, name: string): Cents => jobAvailable(l, l.jobs.find((j) => j.name === name)!.id)

async function openEveryday(page: Page) {
  await page.getByRole('link', { name: 'Accounts' }).click()
  await button(page, 'Change Everyday').click()
  return cardOf(page, 'Everyday')
}

async function recordElsewhere({ backend, person }: Pick<Where, 'backend' | 'person'>, amount: Cents) {
  const db = backend.db.client(person)
  const accountId = (await loadLedger(db)).accounts[0]!.id
  const row = { accountId, date: today(), amount, description: 'Elsewhere', merchant: 'Elsewhere', confirmed: true, counted: true, debtPortion: 0 }
  await addTxns(db, [row], crypto.randomUUID())
}

test.describe('the cases that recorded wrong money', () => {
  test('moving all of a job, saved with the reply lost, moves it once', async ({ page, backend, person, network }) => {
    await giveGroceries(page)
    network.fail('POST', '/rpc/assign_money', 'lost')
    await groceriesToDining(page)
    await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('')
    await expect(page.getByRole('alert')).toHaveCount(0)
    const l = await ledgerOf({ backend, person })
    expect([inJob(l, 'Dining'), inJob(l, 'Groceries'), summary(l).noJobYet]).toEqual([48_000, 0, 252_000])
    expect(l.assignments).toHaveLength(2)
  })

  test('moving all the free money, saved with the reply lost, just succeeds', async ({ page, backend, person, network }) => {
    await reachMoney(page)
    network.fail('POST', '/rpc/assign_money', 'lost')
    await giveAll(page, 'Dining')
    await expect(page.getByText('Every dollar has a job')).toBeVisible()
    await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('')
    await expect(page.getByText(/couldn't|\$0 to move/)).toHaveCount(0)
    expect((await ledgerOf({ backend, person })).assignments).toHaveLength(1)
  })

  test('a balance that was refused is worked out again from what is there now', async ({ page, backend, person, network }) => {
    await finishSetup(page)
    const card = await openEveryday(page)
    await card.getByLabel('What is the balance now?').fill('3120')
    network.fail('POST', '/rpc/correct_balance', 'refused')
    await recordElsewhere({ backend, person }, -5_000)
    await button(page, 'Save balance').click()
    await expect(card.getByRole('alert')).toContainText(NOT_SAVED)
    await expect(card.getByText('$2,950', { exact: true })).toBeVisible()
    await expect(card.getByLabel('What is the balance now?')).toHaveValue('3120')
    await button(page, 'Save balance').click()
    await expect(card.getByText('$3,120', { exact: true })).toBeVisible()
    const l = await ledgerOf({ backend, person })
    expect(accountBalance(l, l.accounts[0]!.id)).toBe(312_000)
    expect(l.txns.map((t) => t.amount).toSorted((a, b) => a - b)).toEqual([-5_000, 17_000])
  })
})

interface Kind {
  name: string
  path: string
  reach: (page: Page) => Promise<unknown>
  save: (page: Page) => Promise<unknown>
  /** What the screen shows once it is saved. */
  done: (page: Page) => Promise<unknown>
  /** What it says when the request never arrived, if other than that nothing was saved. */
  notSaved?: string
  /** How many rows this save makes. */
  count: (where: Where) => Promise<number>
}

/** Every kind of save on these screens that adds something. */
const KINDS: Kind[] = [
  {
    name: 'an account in setup',
    path: '/accounts',
    reach: signIn,
    save: async (page) => {
      if ((await page.getByLabel('Name', { exact: true }).inputValue()) === '') {
        await page.getByLabel('Name', { exact: true }).fill('Everyday')
        await page.getByLabel(/^How much/).fill('3000')
      }
      await button(page, 'Add account').click()
    },
    done: async (page) => {
      await expect(page.getByRole('heading', { name: 'Everyday' })).toBeVisible()
      await expect(page.getByLabel('Name', { exact: true })).toHaveValue('')
    },
    count: async (where) => (await ledgerOf(where)).accounts.length,
  },
  {
    name: 'an account added later',
    path: '/accounts',
    reach: async (page) => {
      await finishSetup(page)
      await page.getByRole('link', { name: 'Accounts' }).click()
      await button(page, 'Add an account').click()
      await page.getByLabel('What kind of account is it?').selectOption({ label: 'Cash' })
      await page.getByLabel('Name', { exact: true }).fill('Wallet')
      await page.getByLabel(/^How much/).fill('40')
    },
    save: (page) => button(page, 'Add account').click(),
    done: async (page) => {
      await expect(page.getByRole('heading', { name: 'Wallet' })).toBeVisible()
      await expect(button(page, 'Add an account')).toBeVisible()
    },
    // Leaving out the one from setup.
    count: async (where) => (await ledgerOf(where)).accounts.length - 1,
  },
  {
    name: 'a job of their own',
    path: '/jobs',
    reach: async (page) => {
      await reachJobs(page)
      await button(page, 'Add your own').click()
      await page.getByLabel('Name', { exact: true }).fill('Haircuts')
    },
    save: (page) => button(page, 'Add job').click(),
    done: async (page) => {
      await expect(page.getByRole('heading', { name: 'Haircuts' })).toBeVisible()
      await expect(button(page, 'Add your own')).toBeVisible()
    },
    count: async (where) => (await ledgerOf(where)).jobs.length,
  },
  {
    name: 'a starter job',
    path: '/jobs',
    reach: async (page) => {
      await reachJobs(page)
      await page.getByRole('checkbox', { name: 'Groceries' }).check()
    },
    save: (page) => button(page, 'Continue').click(),
    done: (page) => expect(heading(page, 'Give every dollar a job')).toBeVisible(),
    count: async (where) => (await ledgerOf(where)).jobs.length,
  },
  {
    name: 'a suggestion',
    path: '/rpc/assign_money',
    reach: reachMoney,
    save: (page) => button(page, /^Give \$480 to Groceries/).click(),
    done: (page) => expect(page.getByText('$2,520 has no job yet')).toBeVisible(),
    count: async (where) => (await ledgerOf(where)).assignments.length,
  },
  {
    name: 'a move',
    path: '/rpc/assign_money',
    reach: reachMoney,
    save: (page) => giveAll(page, 'Dining'),
    done: (page) => expect(page.getByText('Every dollar has a job')).toBeVisible(),
    count: async (where) => (await ledgerOf(where)).assignments.length,
  },
  {
    name: 'the end of setup',
    path: '/rpc/finish_checkin',
    // The day itself was.
    notSaved: 'Only part of that was saved',
    reach: async (page) => {
      await reachJobs(page)
      await button(page, 'Continue').click()
      await button(page, /for later$/).click()
      await page.getByRole('radio', { name: 'Wednesday' }).check()
    },
    save: (page) => button(page, 'Finish setup').click(),
    done: (page) => expect(page.getByRole('link', { name: 'Accounts' })).toBeVisible(),
    count: async ({ backend, person }) => {
      const db = backend.db.client(person)
      expect((await loadProfile(db))?.checkinDay).toBe(3)
      return (await loadCheckins(db)).length
    },
  },
  {
    name: 'a balance',
    path: '/rpc/correct_balance',
    reach: async (page) => {
      await finishSetup(page)
      const card = await openEveryday(page)
      await card.getByLabel('What is the balance now?').fill('3120')
    },
    save: (page) => button(page, 'Save balance').click(),
    done: async (page) => {
      await expect(cardOf(page, 'Everyday').getByText('$3,120', { exact: true })).toBeVisible()
      await expect(page.getByLabel('What is the balance now?')).toHaveValue('')
    },
    count: async (where) => (await ledgerOf(where)).txns.length,
  },
]

for (const { name, path, reach, save, done, count, notSaved = NOT_SAVED } of KINDS) {
  test.describe(name, () => {
    test('saved with the reply lost counts as saved', async ({ page, backend, person, network }) => {
      await reach(page)
      network.fail('POST', path, 'lost')
      await save(page)
      await done(page)
      await expect(page.getByRole('alert')).toHaveCount(0)
      expect(await count({ page, backend, person, network })).toBe(1)
      expect(await unsettled(page)).toEqual([])
    })

    test('that never arrived says so, and the next press saves it', async ({ page, backend, person, network }) => {
      const where = { page, backend, person, network }
      await reach(page)
      network.fail('POST', path, 'refused')
      await save(page)
      await expect(page.getByRole('alert')).toContainText(notSaved)
      expect(await count(where)).toBe(0)
      await save(page)
      await done(page)
      expect(await count(where)).toBe(1)
    })

    test('that turns up after it was cancelled is refused', async ({ page, backend, person, network }) => {
      const where = { page, backend, person, network }
      await reach(page)
      network.fail('POST', path, 'late')
      await save(page)
      await expect(page.getByRole('alert')).toContainText(notSaved)
      expect(await network.deliverLate()).toEqual([{ status: 400, message: 'cancelled' }])
      expect(await count(where)).toBe(0)
      await save(page)
      await done(page)
      expect(await count(where)).toBe(1)
    })
  })
}

test.describe('while it still cannot be found out', () => {
  for (const how of ['lost', 'refused'] as const) {
    test(`nothing else can be saved, then it recovers (${how})`, async ({ page, backend, person, network }) => {
      await giveGroceries(page)
      network.fail('POST', '/rpc/assign_money', how)
      network.fail('POST', '/rpc/settle_write', 'refused', 2)
      await groceriesToDining(page)
      await expect(page.getByRole('status')).toContainText(UNKNOWN)
      await expect(page.getByRole('alert')).toContainText(UNKNOWN)
      await expect(button(page, 'Move money')).toBeDisabled()
      await expect(button(page, /^Give \$150/)).toBeDisabled()
      await expect(button(page, 'Place them all for me')).toBeDisabled()

      await checkAgain(page).click()
      await expect(checkAgain(page)).toBeEnabled()
      await expect(button(page, 'Move money')).toBeDisabled()
      await checkAgain(page).click()

      await expect(button(page, 'Move money')).toBeEnabled()
      await expect(page.getByText(UNKNOWN)).toHaveCount(0)
      const moved = how === 'lost'
      await expect(page.getByLabel('Amount', { exact: true })).toHaveValue(moved ? '' : '480')
      if (moved) await expect(page.getByRole('status')).toContainText('was saved')
      else await expect(page.getByRole('alert')).toContainText(NOT_SAVED)
      const l = await ledgerOf({ backend, person })
      expect([inJob(l, 'Dining'), inJob(l, 'Groceries')]).toEqual(moved ? [48_000, 0] : [0, 48_000])
    })
  }

  test('it finds out by itself once the connection is back', async ({ page, backend, person, network }) => {
    await finishSetup(page)
    const card = await openEveryday(page)
    await card.getByLabel('What is the balance now?').fill('3120')
    network.fail('POST', '/rpc/correct_balance', 'lost')
    network.fail('POST', '/rpc/settle_write', 'refused')
    await button(page, 'Save balance').click()
    await expect(card.getByRole('alert')).toContainText(UNKNOWN)
    await network.setOffline(true)
    await expect(page.getByText("You're offline")).toBeVisible()
    await checkAgain(page).click()
    await expect(card.getByRole('alert')).toContainText(UNKNOWN)
    await network.setOffline(false)
    await expect(card.getByText('$3,120', { exact: true })).toBeVisible()
    await expect(card.getByLabel('What is the balance now?')).toHaveValue('')
    expect((await ledgerOf({ backend, person })).txns).toHaveLength(1)
  })

  for (const how of ['lost', 'late'] as const) {
    test(`closing and opening the app settles it before anything else (${how})`, async ({ page, backend, person, network }) => {
      await giveGroceries(page)
      network.fail('POST', '/rpc/assign_money', how)
      network.fail('POST', '/rpc/settle_write', 'refused', 2)
      await groceriesToDining(page)
      await expect(page.getByRole('status')).toContainText(UNKNOWN)
      const kept = await page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith('unsettled')))
      expect(kept).toHaveLength(1)
      // Whose it is and the key: nothing about the money.
      expect(kept[0]![0]).toMatch(/^unsettled:[0-9a-f-]{36}$/)
      expect(kept[0]![1]).toBe(person.sub)

      await page.reload()
      await expect(page.getByRole('status')).toContainText(UNKNOWN)
      await expect(button(page, 'Move money')).toBeDisabled()
      await checkAgain(page).click()
      await expect(button(page, 'Move money')).toBeEnabled()
      await expect(page.getByRole('status')).toContainText(how === 'lost' ? 'was saved' : "wasn't saved")
      if (how === 'late') expect(await network.deliverLate()).toEqual([{ status: 400, message: 'cancelled' }])
      const l = await ledgerOf({ backend, person })
      expect(inJob(l, 'Dining')).toBe(how === 'lost' ? 48_000 : 0)
      expect(await unsettled(page)).toEqual([])
    })
  }

  test('signing out forgets it', async ({ page, network }) => {
    await reachMoney(page)
    network.fail('POST', '/rpc/assign_money', 'lost')
    network.fail('POST', '/rpc/settle_write', 'refused')
    await button(page, /^Give \$480 to Groceries/).click()
    await expect(page.getByRole('status')).toContainText(UNKNOWN)
    await button(page, 'Sign out').click()
    await expect(button(page, 'Continue with Google')).toBeVisible()
    expect(await page.evaluate(() => localStorage.length)).toBe(0)
  })
})

test.describe('a save that fails after its form has closed', () => {
  test('says so wherever they are, until dismissed', async ({ page, backend, person, network }) => {
    await finishSetup(page)
    const card = await openEveryday(page)
    await card.getByLabel('What is the balance now?').fill('3120')
    const release = network.hold('/rpc/correct_balance')
    await button(page, 'Save balance').click()
    await page.getByRole('link', { name: 'Home' }).click()
    release('dropped')
    await expect(page.getByRole('status')).toContainText("Your last change wasn't saved")
    expect((await ledgerOf({ backend, person })).txns).toEqual([])

    // Another save going well doesn't take it away.
    await openEveryday(page)
    await card.getByLabel('What is the balance now?').fill('3120')
    await button(page, 'Save balance').click()
    await expect(card.getByText('$3,120', { exact: true })).toBeVisible()
    await expect(page.getByRole('status')).toContainText("Your last change wasn't saved")
    await button(page, 'Dismiss').click()
    await expect(page.getByRole('status')).toHaveText('')
  })

  test('gives the reason when it was refused', async ({ page, backend, person, network }) => {
    await giveGroceries(page)
    await page.getByLabel('From', { exact: true }).selectOption({ label: 'Groceries ($480)' })
    const release = network.hold('/rpc/assign_money')
    await giveAll(page, 'Dining')
    await button(page, 'Back').click()
    await expect(heading(page, 'Pick some jobs')).toBeVisible()
    const groceries = (await ledgerOf({ backend, person })).jobs.find((j) => j.name === 'Groceries')!.id
    await backend.db.as(person, (sql) => sql(`select assign_money($1, null, 48000, '${today()}', 'elsewhere')`, [groceries]))
    release('sent')
    await expect(page.getByRole('status')).toContainText("Your last change wasn't saved. The figures have changed since you last saw them")
    await button(page, 'Dismiss').click()
    await expect(page.getByRole('status')).toHaveText('')
  })

  test('is not said twice while the form is still there', async ({ page, network }) => {
    await finishSetup(page)
    const card = await openEveryday(page)
    await card.getByLabel('What is the balance now?').fill('3120')
    network.fail('POST', '/rpc/correct_balance', 'refused')
    await button(page, 'Save balance').click()
    await expect(card.getByRole('alert')).toContainText(NOT_SAVED)
    await expect(page.getByRole('status')).toHaveText('')
  })
})

test('opening the app with several saves to settle says when only some were saved', async ({ page, backend, person }) => {
  await giveGroceries(page)
  const [saved, lost] = [crypto.randomUUID(), crypto.randomUUID()]
  const dining = (await ledgerOf({ backend, person })).jobs.find((j) => j.name === 'Dining')!.id
  await backend.db.as(person, (sql) => sql(`select assign_money(null, $1, 100, '${today()}', $2)`, [dining, saved]))
  await page.evaluate(([keys, id]) => keys!.forEach((k) => localStorage.setItem(`unsettled:${k}`, id)), [[saved, lost], person.sub!] as const)
  await page.reload()
  await expect(page.getByRole('status')).toContainText("some of your last changes weren't saved")
})

test.describe('placing everything', () => {
  const amounts = async (where: Pick<Where, 'backend' | 'person'>) =>
    (await ledgerOf(where)).assignments.map((a) => a.amount).toSorted((a, b) => a - b)

  test('carries on when a lost reply turns out to have been saved', async ({ page, backend, person, network }) => {
    await reachMoney(page)
    network.fail('POST', '/rpc/assign_money', 'lost')
    await button(page, 'Place them all for me').click()
    await expect(page.getByText('$2,250 has no job yet')).toBeVisible()
    expect(await amounts({ backend, person })).toEqual([12_000, 15_000, 48_000])
  })

  test('stops when it had to wait to find out, and keeps the rest on offer', async ({ page, backend, person, network }) => {
    await reachMoney(page)
    network.fail('POST', '/rpc/assign_money', 'lost')
    network.fail('POST', '/rpc/settle_write', 'refused')
    await button(page, 'Place them all for me').click()
    await checkAgain(page).click()
    await expect(page.getByRole('alert')).toContainText('Only part of that was saved')
    // The form has said it, and nothing says otherwise.
    await expect(page.getByRole('status')).toHaveText('')
    await expect(button(page, /^Give \$/)).toHaveCount(2)
    await button(page, 'Place them all for me').click()
    await expect(page.getByText('$2,250 has no job yet')).toBeVisible()
    expect(await amounts({ backend, person })).toEqual([12_000, 15_000, 48_000])
  })
})

test.describe('changes that set a value', () => {
  for (const how of ['lost', 'refused'] as const) {
    test(`are shown as they now stand, and can be repeated (${how})`, async ({ page, backend, person, network }) => {
      await finishSetup(page)
      const card = await openEveryday(page)
      await card.getByLabel('Name', { exact: true }).fill('Main')
      network.fail('PATCH', '/accounts', how)
      await button(page, 'Save name').click()
      await expect(page.getByRole('alert')).toContainText(UNKNOWN)
      await expect(page.getByRole('heading', { name: how === 'lost' ? 'Main' : 'Everyday', exact: true })).toBeVisible()
      await button(page, 'Save name').click()
      await expect(page.getByRole('heading', { name: 'Main', exact: true })).toBeVisible()
      await expect(page.getByRole('alert')).toHaveCount(0)
      expect((await ledgerOf({ backend, person })).accounts).toMatchObject([{ name: 'Main' }])
    })
  }
})

test('the job money comes from stays chosen when it empties, and says so', async ({ page, backend, person }) => {
  await giveGroceries(page)
  await page.getByLabel('From', { exact: true }).selectOption({ label: 'Groceries ($480)' })
  await page.getByLabel('To', { exact: true }).selectOption({ label: 'Dining' })
  await page.getByLabel('Amount', { exact: true }).fill('480')
  const groceries = (await ledgerOf({ backend, person })).jobs.find((j) => j.name === 'Groceries')!.id
  await backend.db.as(person, (sql) =>
    sql(`select assign_money($1, null, 48000, '${today()}', 'elsewhere')`, [groceries]),
  )
  await page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.getByText('Groceries has nothing left to move')).toBeVisible()
  await expect(page.getByLabel('From', { exact: true })).toHaveValue(groceries)
  await button(page, 'Move money').click()
  await expect(page.getByLabel('From', { exact: true })).toHaveValue(groceries)
  expect((await ledgerOf({ backend, person })).assignments).toHaveLength(2)
})

test('a reload in the background tries again by itself before going read-only', async ({ page, network }) => {
  await finishSetup(page)
  await page.getByRole('link', { name: 'Accounts' }).click()
  // The database client itself makes four tries.
  network.fail('GET', '/accounts', 'refused', 4)
  const loaded = page.waitForResponse((r) => r.url().includes('/accounts') && r.ok(), { timeout: 25_000 })
  await page.evaluate(() => {
    const seen: string[] = []
    Object.assign(window, { seen })
    new MutationObserver(() => seen.push(document.body.innerText)).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await loaded
  await expect(button(page, 'Add an account')).toBeEnabled()
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen.filter((t) => t.includes("couldn't be loaded")))).toEqual([])
})

test('continuing with a job still in the form asks first', async ({ page, backend, person }) => {
  await reachJobs(page)
  await button(page, 'Add your own').click()
  await page.getByLabel('Name', { exact: true }).fill('Haircuts')
  await button(page, 'Continue').click()
  await expect(page.getByRole('alert')).toContainText('still in the form')
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Haircuts')
  await button(page, 'Add job').click()
  await expect(page.getByRole('heading', { name: 'Haircuts' })).toBeVisible()
  await button(page, 'Add your own').click()
  await page.getByLabel('Name', { exact: true }).fill('Other')
  await button(page, 'Continue').click()
  await button(page, 'Continue without it').click()
  await expect(heading(page, 'Give every dollar a job')).toBeVisible()
  expect((await ledgerOf({ backend, person })).jobs).toHaveLength(1)
})
