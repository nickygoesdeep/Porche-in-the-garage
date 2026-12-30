import type { Page } from '@playwright/test'
import { addDays, addMonths, formatDay } from '../../core/src/dates.js'
import { accountBalance } from '../../core/src/ledger.js'
import { loadImports } from '../../data/imports.js'
import { setRule } from '../../data/rules.js'
import { addTxns, undoImport, updateTxn } from '../../data/writes.js'
import { setRowCap } from '../db/harness.js'
import { bankFile, chooseFile, longFile, openImport } from './bankFiles.js'
import { faults, faultsAtEveryWidth, setTextSize } from './faults.js'
import { expect, heading, notices, signIn, test } from './fixtures.js'
import { today, usd, World, type Where } from './world.js'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const nthDay = (days: number) => formatDay(addDays(today, -days), today)
const fact = (page: Page, name: string) => page.locator('dl.facts > div').filter({ has: page.locator('dt', { hasText: new RegExp(`^${name}$`) }) }).locator('dd')
/** What the account holds now, and once this is imported. */
const nowAndAfter = (page: Page, account: string) => page.getByRole('row', { name: new RegExp(`^${account} balance`) })

/** $1,000 in checking, a card owing $500 with $300 of it old, and two jobs. */
async function start(page: Page, where: Where): Promise<World> {
  const w = new World(where)
  await w.account('Everyday', 'checking', usd(1000))
  await w.account('Visa', 'card', usd(-500), usd(300))
  await w.job('Groceries', 'spending', {}, usd(300))
  await w.job('Dining', 'spending', {}, usd(100))
  await w.ready()
  await signIn(page)
  await openImport(page)
  await expect(heading(page, 'Import a bank file')).toBeFocused()
  return w
}
const choose = async (page: Page, account: string, text: string | Buffer) => {
  await page.getByLabel('Which account is it from?').selectOption({ label: account })
  await chooseFile(page, text)
}
const balance = async (w: World, account: string) => accountBalance(await w.load(), w.accounts[account]!)

test('a file with one bad row: seen first, imported, not imported twice, and undone', async ({ page, backend, person }) => {
  const w = await start(page, { backend, person })
  await choose(page, 'Everyday', bankFile('one-bad-row'))
  await expect(page.getByRole('heading', { name: '4 new' })).toBeVisible()
  await expect(fact(page, 'In this file')).toHaveText('4 transactions')
  await expect(fact(page, 'Dates')).toHaveText(`${nthDay(6)} to ${nthDay(2)}`)
  await expect(fact(page, 'Money in')).toHaveText('$2,150.00')
  await expect(fact(page, 'Money out')).toHaveText('$95.07')
  await expect(nowAndAfter(page, 'Everyday')).toHaveText('Everyday balanceNow $1,000.00After $3,054.93')
  await expect(page.getByText("Line 5: amount can't be read.")).toBeVisible()
  await expect(page.getByText('JUNIPER BAKERY,six dollars')).toBeVisible()
  const coffee = page.locator('.txn').filter({ hasText: 'Tidepool Coffee' })
  await expect(coffee).toContainText('$4.75')
  await expect(coffee).toContainText('Money out')
  await expect(coffee).not.toContainText(/[-−]\$/)
  await expect(page.getByText('bank.csv')).toBeVisible()
  // Nothing is saved by looking.
  expect((await w.load()).txns).toEqual([])

  await button(page, 'Import 4 transactions').click()
  await expect(page.getByRole('heading', { name: 'Imported 4 transactions' })).toBeFocused()
  await expect(page.getByText('4 need a look')).toBeVisible()
  expect(await balance(w, 'Everyday')).toBe(usd(3054.93))
  // The refused row is still there to add.
  await expect(page.getByText("Line 5: amount can't be read.")).toBeVisible()

  await chooseFile(page, bankFile('one-bad-row'))
  await expect(page.getByRole('heading', { name: '0 new' })).toBeVisible()
  await expect(button(page, 'Nothing new to import')).toBeDisabled()
  await expect(page.getByText('4 are already there from an earlier import.')).toBeVisible()

  await page.getByRole('link', { name: 'Activity', exact: true }).first().click()
  await page.getByRole('link', { name: 'Past imports' }).click()
  await expect(heading(page, 'Past imports')).toBeVisible()
  expect(await faults(page)).toEqual([])
  await button(page, /^Undo the Everyday import/).click()
  await expect(page.getByText('This deletes the 4 transactions it added.')).toBeVisible()
  await expect(page.getByRole('listitem').locator('.inset')).toHaveCount(1)
  await button(page, 'Undo this import').click()
  await expect(page.getByText('The import was undone.')).toBeVisible()
  expect((await w.load()).txns).toEqual([])
})

test('a refused row is added by hand, before importing', async ({ page, backend, person }) => {
  const w = await start(page, { backend, person })
  await choose(page, 'Everyday', bankFile('one-bad-row'))
  await button(page, 'Add it by hand: line 5').click()
  await expect(page.getByRole('heading', { name: 'Line 5, by hand' })).toBeFocused()
  await expect(page.locator('main .button:not(.outline, .text)')).toHaveText(['Add it'])
  await page.getByLabel('Who did you pay?').fill('Juniper Bakery')
  await page.getByLabel('Amount', { exact: true }).fill('6')
  await page.getByLabel('Date', { exact: true }).fill(addDays(today, -5))
  await page.getByLabel('Which job is it for?').selectOption({ label: 'Dining ($100)' })
  await button(page, 'Add it').click()
  await expect(page.getByText('Added by hand.')).toBeVisible()
  // The preview is still there, with the balance as it is now.
  await expect(nowAndAfter(page, 'Everyday')).toHaveText('Everyday balanceNow $994.00After $3,048.93')
  await button(page, 'Import 4 transactions').click()
  await expect(page.getByRole('heading', { name: 'Imported 4 transactions' })).toBeVisible()
  await expect(page.getByText('Added by hand.')).toBeVisible()
  expect((await w.load()).txns).toHaveLength(5)
  expect(await w.holds('Dining')).toBe(usd(94))
})

test('a row being added by hand stays open while the rest is imported, with the only filled button', async ({ page, backend, person }) => {
  const w = await start(page, { backend, person })
  await choose(page, 'Everyday', bankFile('one-bad-row'))
  const filled = page.locator('main .button:not(.outline, .text)')
  await expect(filled).toHaveText(['Import 4 transactions'])
  await button(page, 'Add it by hand: line 5').click()
  await page.getByLabel('Who did you pay?').fill('Juniper Bakery')
  await button(page, 'Import 4 transactions').click()
  await expect(page.getByRole('heading', { name: 'Imported 4 transactions' })).toBeFocused()
  await expect(page.getByLabel('Who did you pay?')).toHaveValue('Juniper Bakery')
  await expect(filled).toHaveText(['Add it'])
  await button(page, 'Undo').click()
  await expect(page.getByText('This deletes the 4 transactions it added.')).toBeVisible()
  await expect(filled).toHaveText(['Add it'])
  await button(page, 'Cancel').click()
  await expect(filled).toHaveText(['Undo this import'])
  await button(page, 'Keep it').click()
  await expect(filled).toHaveText(['Give jobs'])
  expect((await w.load()).txns).toHaveLength(4)
})

test('a row already there can be added again, and one typed by hand is not added twice', async ({ page, backend, person }) => {
  const w = await start(page, { backend, person })
  await w.spend('Dining', usd(84.12))
  await page.reload()
  await choose(page, 'Everyday', bankFile('one-bad-row'))
  await expect(page.getByRole('heading', { name: '3 new' })).toBeVisible()
  await expect(page.getByText(`You added Shop on ${formatDay(today, today)}.`)).toBeVisible()
  await button(page, 'Import 3 transactions').click()
  await expect(page.getByRole('heading', { name: 'Imported 3 transactions' })).toBeVisible()

  await chooseFile(page, bankFile('one-bad-row'))
  await expect(page.getByRole('heading', { name: '0 new' })).toBeVisible()
  await button(page, 'Show: Already there').click()
  await page.getByRole('listitem').filter({ hasText: 'Tidepool Coffee' }).getByRole('checkbox').check()
  await button(page, 'Import 1 transaction').click()
  await expect(page.getByRole('heading', { name: 'Imported 1 transaction' })).toBeVisible()
  expect((await w.load()).txns.filter((t) => t.merchant === 'Tidepool Coffee')).toHaveLength(2)
})

test.describe('which way the money went', () => {
  test('is asked when every amount is positive', async ({ page, backend, person }) => {
    const w = await start(page, { backend, person })
    await choose(page, 'Visa', bankFile('all-positive'))
    // Until they say, nothing on screen says which way it went.
    await expect(fact(page, 'Total')).toHaveText('$100.00')
    await expect(page.getByText(/Money (in|out)/)).toHaveCount(0)
    await expect(nowAndAfter(page, 'Visa')).toHaveCount(0)
    await button(page, 'Import 2 transactions').click()
    await expect(page.getByText('Choose one, so that the money goes the right way.')).toBeVisible()
    await expect(page.getByRole('radio', { name: /Purchases/ })).toBeFocused()
    expect((await w.load()).txns).toEqual([])
    await page.getByRole('radio', { name: /Purchases/ }).check()
    await expect(fact(page, 'Money out')).toHaveText('$100.00')
    await expect(nowAndAfter(page, 'Visa')).toHaveText('Visa balanceNow −$500.00After −$600.00')
    await button(page, 'Import 2 transactions').click()
    await expect(page.getByRole('heading', { name: 'Imported 2 transactions' })).toBeVisible()
    expect(await balance(w, 'Visa')).toBe(usd(-600))
    // Next time, that answer is filled in.
    await chooseFile(page, bankFile('all-positive'))
    await expect(page.getByRole('radio', { name: /Purchases/ })).toBeChecked()
    await expect(page.getByRole('heading', { name: '0 new' })).toBeVisible()
  })

  test('is swapped in one tap, with a warning when a card looks wrong', async ({ page, backend, person }) => {
    const w = await start(page, { backend, person })
    await choose(page, 'Visa', bankFile('card-swapped'))
    await expect(page.getByText('In and out may be the wrong way round.')).toBeVisible()
    await expect(fact(page, 'Money in')).toHaveText('$100.00')
    await button(page, 'Swap money in and out').click()
    await expect(fact(page, 'Money in')).toHaveText('$12.00')
    await expect(fact(page, 'Money out')).toHaveText('$100.00')
    await expect(page.getByText('In and out may be the wrong way round.')).toHaveCount(0)
    await button(page, 'Import 3 transactions').click()
    await expect(page.getByRole('heading', { name: 'Imported 3 transactions' })).toBeVisible()
    expect(await balance(w, 'Visa')).toBe(usd(-588))
  })
})

test('day-first dates are read, and unclear ones are pointed out', async ({ page, backend, person }) => {
  const w = await start(page, { backend, person })
  await choose(page, 'Everyday', bankFile('unclear-dates'))
  await expect(page.getByText('These dates would fit with the day first or the month first.')).toBeVisible()
  await expect(page.getByLabel('How are the dates written?')).toHaveValue('MDY')
  await expect(fact(page, 'Dates')).toContainText('Feb 3')
  await page.getByLabel('How are the dates written?').selectOption('DMY')
  await expect(fact(page, 'Dates')).toContainText('Mar 2')

  await chooseFile(page, bankFile('day-first', 'DMY'))
  await expect(page.getByLabel('How are the dates written?')).toHaveValue('DMY')
  await expect(fact(page, 'Dates')).toHaveText(`${nthDay(25)} to ${nthDay(1)}`)
  await button(page, 'Import 7 transactions').click()
  await expect(page.getByRole('heading', { name: 'Imported 7 transactions' })).toBeVisible()
  expect((await w.load()).txns.map((t) => t.date).toSorted()[0]).toBe(addDays(today, -25))
})

test('columns with unusual names are chosen by hand', async ({ page, backend, person }) => {
  const w = await start(page, { backend, person })
  await choose(page, 'Everyday', bankFile('odd-names'))
  await expect(page.getByRole('heading', { name: 'Which column is which?' })).toBeVisible()
  await page.getByLabel('Date', { exact: true }).selectOption('When')
  await page.getByLabel('Description', { exact: true }).selectOption('What')
  await page.getByLabel('Amount', { exact: true }).selectOption('How much')
  await page.getByLabel('How are the dates written?').selectOption('MDY')
  await button(page, 'Import 2 transactions').click()
  await expect(page.getByRole('heading', { name: 'Imported 2 transactions' })).toBeVisible()
  expect(await balance(w, 'Everyday')).toBe(usd(1861.4))
  // And remembered.
  await chooseFile(page, bankFile('odd-names'))
  await expect(page.getByRole('heading', { name: '0 new' })).toBeVisible()
})

test('a file chosen straight after an import waits until what is there is read again', async ({ page, backend, person }) => {
  await start(page, { backend, person })
  await choose(page, 'Everyday', bankFile('odd-names'))
  await page.getByLabel('Date', { exact: true }).selectOption('When')
  await page.getByLabel('Description', { exact: true }).selectOption('What')
  await page.getByLabel('Amount', { exact: true }).selectOption('How much')
  await page.getByLabel('How are the dates written?').selectOption('MDY')
  let release!: () => void
  const released = new Promise<void>((resolve) => (release = resolve))
  await page.route(/transactions\?.*fingerprint/, async (route) => {
    await released
    await route.fallback()
  })
  await button(page, 'Import 2 transactions').click()
  await expect(page.getByRole('heading', { name: 'Imported 2 transactions' })).toBeVisible()
  await chooseFile(page, bankFile('odd-names'))
  await expect(page.getByText("Checking what's there already...")).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Which column is which?' })).toHaveCount(0)
  release()
  await expect(page.getByRole('heading', { name: '0 new' })).toBeVisible()
})

test('what cannot be read is refused in words, and nothing is kept', async ({ page, backend, person }) => {
  const w = await start(page, { backend, person })
  const cases: [string | Buffer, string][] = [
    ['', 'That file is empty.'],
    ['just words', "That isn't a CSV file."],
    ['%PDF-1.7', "That's a PDF."],
    [Buffer.from([0x50, 0x4b, 3, 4, 20, 0]), "That's a spreadsheet, not a CSV."],
    ['Date,Description,Amount\n' + '01/02/2026,A,-1\n'.repeat(5001), 'more than 5,000 rows'],
    [Buffer.alloc(5_000_001, 'a'), 'That file is over 5 MB.'],
  ]
  await page.getByLabel('Which account is it from?').selectOption({ label: 'Everyday' })
  for (const [file, words] of cases) {
    await chooseFile(page, file)
    await expect(page.getByRole('alert').filter({ hasText: words })).toBeVisible()
    await expect(button(page, /^Import/)).toHaveCount(0)
  }
  // An older encoding is read, with a warning.
  await chooseFile(page, Buffer.from(bankFile('odd-names').replace('When,What,How much', 'Date,Description,Amount').replace('HARBOR', 'CAF\u00c9'), 'latin1'))
  await expect(page.getByText('This file is in an older format.')).toBeVisible()
  await expect(page.getByText(/Caf\u00c9 Hardware/i).first()).toBeVisible()
  expect((await w.load()).txns).toEqual([])
})

test('other currencies are refused, and rows from before the account started are kept as history', async ({ page, backend, person }) => {
  const w = await start(page, { backend, person })
  await choose(page, 'Everyday', bankFile('other-currency'))
  await expect(page.getByText('Line 2: not in US dollars.')).toBeVisible()
  await expect(page.getByRole('heading', { name: '1 new' })).toBeVisible()
  await chooseFile(page, bankFile('around-the-start'))
  await expect(page.getByText(/2 are from .* or earlier\. Everyday started that day/)).toBeVisible()
  await expect(nowAndAfter(page, 'Everyday')).toHaveText('Everyday balanceNow $1,000.00After $993.80')
  await button(page, 'Import 3 transactions').click()
  await expect(page.getByText('1 needs a look, to give it a job.')).toBeVisible()
  expect(await balance(w, 'Everyday')).toBe(usd(993.8))
})

test("a file's words are only ever text", async ({ page, backend, person }) => {
  await start(page, { backend, person })
  page.on('dialog', () => expect(true, 'a script from the file ran').toBe(false))
  await choose(page, 'Everyday', bankFile('untrusted'))
  await expect(page.getByText(/<img src=x/i).first()).toBeVisible()
  await button(page, 'Import 2 transactions').click()
  await page.getByRole('link', { name: 'See all activity' }).click()
  await expect(page.getByText(/<img src=x/i).first()).toBeVisible()
  await expect(page.getByRole('main').locator('img')).toHaveCount(0)
})

test.describe('when the connection fails', () => {
  test('a lost reply imports once', async ({ page, backend, person, network }) => {
    const w = await start(page, { backend, person })
    await choose(page, 'Everyday', bankFile('one-bad-row'))
    network.fail('POST', '/rpc/import_transactions', 'lost')
    await button(page, 'Import 4 transactions').click()
    await expect(page.getByRole('heading', { name: 'Imported 4 transactions' })).toBeVisible()
    expect((await w.load()).txns).toHaveLength(4)
  })

  test('an import that was saved is never said to be gone, when what it did cannot be loaded', async ({ page, backend, person }) => {
    const w = await start(page, { backend, person })
    await choose(page, 'Everyday', bankFile('one-bad-row'))
    let isDown = true
    await page.route(/import_batches/, (route) => (isDown ? route.abort('connectionfailed') : route.fallback()))
    await button(page, 'Import 4 transactions').click()
    await expect(page.getByRole('heading', { name: 'Your import was saved' })).toBeFocused({ timeout: 15_000 })
    await expect(page.getByText("What it did will show here once your money can be loaded again.")).toBeVisible()
    await expect(page.getByText("That import isn't here any more")).toHaveCount(0)
    expect((await w.load()).txns).toHaveLength(4)
    isDown = false
    await button(page, 'Try again').first().click()
    await expect(page.getByRole('heading', { name: 'Imported 4 transactions' })).toBeVisible()
  })

  test('an import undone on another device is not called saved once this one has loaded that, online or not', async ({ page, backend, person, network }) => {
    const w = await start(page, { backend, person })
    await choose(page, 'Everyday', bankFile('one-bad-row'))
    await button(page, 'Import 4 transactions').click()
    await expect(page.getByRole('heading', { name: 'Imported 4 transactions' })).toBeVisible()
    const [batch] = await loadImports(w.db)
    await undoImport(w.db, batch!.id)
    await page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')))
    await expect(page.getByText("That import isn't here any more")).toBeVisible()
    await network.setOffline(true)
    await expect(notices(page)).toContainText("You're offline.")
    await expect(page.getByText("That import isn't here any more")).toBeVisible()
    await expect(page.getByText('Your import was saved')).toHaveCount(0)
  })

  test('an import that never arrived says so, keeps the preview, and can be sent again', async ({ page, backend, person, network }) => {
    const w = await start(page, { backend, person })
    await choose(page, 'Everyday', bankFile('one-bad-row'))
    network.fail('POST', '/rpc/import_transactions', 'late')
    await button(page, 'Import 4 transactions').click()
    await expect(page.getByText('Nothing was saved. Check the figures, then save it again.')).toBeVisible()
    await button(page, 'Import 4 transactions').click()
    await expect(page.getByRole('heading', { name: 'Imported 4 transactions' })).toBeVisible()
    // The first one turns up at last, and is turned away.
    expect((await network.deliverLate())[0]!.status).toBeGreaterThanOrEqual(400)
    expect((await w.load()).txns).toHaveLength(4)
  })

  test('nothing looks new until what is there can be checked', async ({ page, backend, person, network }) => {
    await start(page, { backend, person })
    network.fail('GET', '/transactions', 'refused', 20)
    await choose(page, 'Everyday', bankFile('one-bad-row'))
    await expect(page.getByText("We couldn't check what's already in Everyday")).toBeVisible({ timeout: 15_000 })
    await expect(button(page, /^Import/)).toHaveCount(0)
    await expect(page.getByText(/\d new/)).toHaveCount(0)
  })

  test('the screen itself, if it cannot be fetched, says so', async ({ page, context, backend, person }) => {
    const w = new World({ backend, person })
    await w.account('Everyday', 'checking', usd(1000))
    await w.ready()
    await context.route(/ImportFile.*\.js/, (route) => route.abort())
    await signIn(page)
    await openImport(page)
    await expect(heading(page, "This screen couldn't be opened")).toBeVisible()
    await expect(page.getByRole('alert')).toContainText('There may be no connection, or')
    await expect(page.getByRole('alert')).toContainText('may have been updated since you opened it')
    await expect(page.locator('main .card').getByRole('button')).toHaveCount(1)
    await context.unroute(/ImportFile.*\.js/)
    await button(page, 'Try again').click()
    await expect(heading(page, 'Import a bank file')).toBeVisible()
  })
})

test('the file is chosen with a button of our own, from the keyboard too', async ({ page, backend, person }) => {
  await start(page, { backend, person })
  const input = page.getByLabel('Bank file (CSV)')
  await expect(input).toHaveAccessibleName('Bank file (CSV) Choose a file')
  await page.getByLabel('Which account is it from?').focus()
  await page.keyboard.press('Tab')
  await expect(input).toBeFocused()
  expect(await page.locator('.file-choice .button').evaluate((e) => getComputedStyle(e).outlineStyle)).toBe('solid')
  // A file can be dropped on the button too, because the field lies over all of it.
  const [field, choose] = [(await input.boundingBox())!, (await page.locator('.file-choice .button').boundingBox())!]
  expect(field.x).toBeLessThanOrEqual(choose.x + 1)
  expect(field.y).toBeLessThanOrEqual(choose.y + 1)
  expect(field.x + field.width).toBeGreaterThanOrEqual(choose.x + choose.width - 1)
  expect(field.y + field.height).toBeGreaterThanOrEqual(choose.y + choose.height - 1)
  const { x, y, width, height } = choose
  for (const at of [[x + 3, y + 3], [x + width / 2, y + height / 2], [x + width - 3, y + height - 3]]) {
    expect(await page.evaluate(([left, top]) => document.elementFromPoint(left!, top!)?.id, at)).toBe('bank-file')
  }
  const chooser = page.waitForEvent('filechooser')
  await page.locator('.file-choice .button').click()
  await chooser
})

for (const size of [16, 32] as const) {
  test(`import and what follows it fit every width with text of ${size}px`, async ({ page, backend, person }) => {
    await setTextSize(page, size)
    const w = await start(page, { backend, person })
    await setRule(w.db, { merchant: 'Corner Cafe', jobId: w.jobs.Dining! })
    await choose(page, 'Everyday', bankFile('one-bad-row'))
    await expect(page.getByRole('heading', { name: '4 new' })).toBeVisible()
    expect(await faultsAtEveryWidth(page), 'the preview').toEqual({})
    // Its last line has no space of its own over the panel's, folded or not.
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 844 })
      const under = await page.locator('.figures').evaluate((e) => {
        const after = [...e.querySelectorAll('[role=cell]')].at(-1)!
        return e.getBoundingClientRect().bottom - after.getBoundingClientRect().bottom + parseFloat(getComputedStyle(after).paddingBottom)
      })
      expect(under, `under the last line at ${width}`).toBeCloseTo(0, 0)
    }
    await button(page, 'Add it by hand: line 5').click()
    await expect(page.getByRole('heading', { name: 'Line 5, by hand' })).toBeVisible()
    expect(await faultsAtEveryWidth(page), 'a line by hand').toEqual({})
    await button(page, 'Cancel').click()
    await button(page, 'Import 4 transactions').click()
    await expect(page.getByRole('heading', { name: 'Imported 4 transactions' })).toBeVisible()
    expect(await faultsAtEveryWidth(page), 'imported').toEqual({})
    const row = (merchant: string, amount: number, date: string, account = 'Everyday', job: string | null = null) => ({
      accountId: w.accounts[account]!, date, amount: usd(amount), description: merchant, merchant, confirmed: true, counted: true, splits: [{ jobId: job, amount: usd(amount) }],
    })
    const months = [2, 1, 0].map((n) => row('Nimbus Mobile', -45, addMonths(addDays(today, -1), -n), 'Everyday', w.jobs.Dining!))
    await addTxns(w.db, [row('To the card', -75, today), row('From checking', 75, today, 'Visa'), ...months], crypto.randomUUID())
    await page.goto('/activity/check')
    await expect(button(page, "It's one transfer")).toBeVisible()
    await button(page, 'Make it a bill').click()
    await expect(button(page, 'Add this bill')).toBeVisible()
    expect(await faultsAtEveryWidth(page), 'a pair, and a bill being made').toEqual({})
    for (const path of ['/activity/check', '/activity/imports', '/activity/rules']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      expect(await faultsAtEveryWidth(page), path).toEqual({})
    }
  })
}

test('money in from a merchant with a rule waits for a look, with the job from the rule first', async ({ page, backend, person }) => {
  const w = await start(page, { backend, person })
  await setRule(w.db, { merchant: 'Corner Cafe', jobId: w.jobs.Dining! })
  await page.reload()
  await choose(page, 'Everyday', `Date,Description,Amount\n${today},CORNER CAFE,20.00\n${today},GREENLEAF,-5.00\n`)
  await button(page, 'Import 2 transactions').click()
  await expect(page.getByText('2 need a look')).toBeVisible()
  expect([await w.holds('Dining'), (await w.load()).txns.find((t) => t.amount > 0)!.splits]).toEqual([usd(100), [{ jobId: null, amount: usd(20) }]])
  await page.getByRole('link', { name: 'Give jobs' }).click()
  await expect(button(page, "That's right")).toHaveCount(0)
  const refund = page.getByRole('listitem').filter({ hasText: 'Corner Cafe' })
  await expect(page.getByText('Your rule puts Corner Cafe in Dining. Choose it here if this is money back.')).toBeVisible()
  const job = page.getByLabel('Does it go straight to a job?')
  await expect(job).toHaveValue('')
  await expect(job.locator('option').nth(1)).toHaveText('Dining ($100)')
  // Nothing is chosen for them.
  await refund.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Choose a job, or "No job yet".')).toBeVisible()
  await job.selectOption({ index: 1 })
  await refund.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Corner Cafe: saved.')).toBeVisible()
  expect(await w.holds('Dining')).toBe(usd(120))
})

test('undoing is refused when something changed after the question was asked', async ({ page, backend, person }) => {
  const w = await start(page, { backend, person })
  await choose(page, 'Everyday', bankFile('one-bad-row'))
  await button(page, 'Import 4 transactions').click()
  await button(page, 'Undo').click()
  await expect(page.getByText('This deletes the 4 transactions it added.')).toBeVisible()
  const coffee = (await w.load()).txns.find((t) => t.merchant === 'Tidepool Coffee')!
  await updateTxn(w.db, coffee.id, { splits: [{ jobId: w.jobs.Dining!, amount: coffee.amount }] })
  await button(page, 'Undo this import').click()
  await expect(page.getByText('The figures have changed since you last saw them')).toBeVisible()
  expect((await w.load()).txns).toHaveLength(4)
  await expect(page.getByText('1 has a job. The money goes back to that job')).toBeVisible()
  await button(page, 'Undo this import').click()
  await expect(page.getByText('The import was undone.')).toBeVisible()
  expect((await w.load()).txns).toEqual([])
})

test('rules fill in jobs, a bill moves on, and undoing after giving jobs says what is lost', async ({ page, backend, person }) => {
  const w = await start(page, { backend, person })
  const due = addDays(today, -3)
  await w.job('Food', 'bill', { target: usd(84.12), dueDate: due, repeat: 'monthly' }, usd(84.12))
  await setRule(w.db, { merchant: 'Greenleaf Grocery', jobId: w.jobs.Food! })
  await page.reload()
  await choose(page, 'Everyday', bankFile('one-bad-row'))
  await button(page, 'Import 4 transactions').click()
  await expect(page.getByText(/^Food is now next due .* It was /)).toBeVisible()
  await page.getByRole('link', { name: 'Give jobs' }).click()
  await expect(heading(page, 'Things to check')).toBeFocused()
  await page.getByRole('listitem').filter({ hasText: 'Greenleaf Grocery' }).getByRole('button', { name: "That's right" }).click()
  await expect(page.getByText('Greenleaf Grocery: saved.')).toBeVisible()
  const tidepool = page.getByRole('listitem').filter({ hasText: 'Tidepool Coffee' })
  await tidepool.getByLabel('Job', { exact: true }).selectOption({ label: 'Dining ($100)' })
  await tidepool.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Tidepool Coffee: saved.')).toBeVisible()
  expect([await w.holds('Food'), await w.holds('Dining')]).toEqual([0, usd(95.25)])

  await page.getByRole('link', { name: 'Activity', exact: true }).first().click()
  await page.getByRole('link', { name: 'Past imports' }).click()
  await button(page, /^Undo the Everyday import/).click()
  await expect(page.getByText('2 have jobs. The money goes back to those jobs')).toBeVisible()
  await expect(page.getByText(/^Food will next be due/)).toBeVisible()
  await button(page, 'Undo this import').click()
  await expect(page.getByText(/^Food is now next due/)).toBeVisible()
  expect([await w.holds('Food'), await w.holds('Dining')]).toEqual([usd(84.12), usd(100)])
})

test('5,000 rows are imported, listed and searched without a wait', async ({ page, backend, person }) => {
  test.setTimeout(120_000)
  const putBack = setRowCap(1000)
  try {
    const w = new World({ backend, person })
    await w.account('Everyday', 'checking', usd(1000))
    await w.ready()
    await signIn(page)
    await openImport(page)
    await chooseFile(page, longFile(5000))
    await expect(page.getByRole('heading', { name: '5,000 new' })).toBeVisible({ timeout: 15_000 })
    // The stand-in database runs in the test's own process, so nothing else moves while it saves.
    await button(page, 'Import 5,000 transactions').click({ timeout: 60_000 })
    await expect(page.getByRole('heading', { name: 'Imported 5,000 transactions' })).toBeVisible({ timeout: 60_000 })
    await page.getByRole('link', { name: 'See all activity' }).click()
    await expect(page.getByText('Showing the newest 100 of 5,000 transactions.')).toBeVisible()
    await expect(page.locator('.txn')).toHaveCount(100)
    await button(page, 'Show 100 more').click()
    await expect(page.locator('.txn')).toHaveCount(200)
    const took = await page.evaluate(async () => {
      const box = document.querySelector<HTMLInputElement>('[role=search] input')!
      const from = performance.now()
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, 'number 17')
      box.dispatchEvent(new Event('input', { bubbles: true }))
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)))
      return performance.now() - from
    })
    await expect(page.getByText(/^Showing the newest 100 of \d+ transactions\.$/)).toBeVisible()
    expect(took).toBeLessThan(500)
    test.info().annotations.push({ type: 'search in 5,000 rows', description: `${Math.round(took)} ms` })
    // Nothing but the wait is new for the lists of things to check.
    await page.getByRole('link', { name: /^Things to check/ }).click()
    await expect(page.getByText('Showing 20 of 180 groups.')).toBeVisible()
  } finally {
    putBack()
  }
})

test('the preview fits, with long names and large amounts', async ({ page, backend, person }) => {
  await start(page, { backend, person })
  const long = 'SUPERCALIFRAGILISTICEXPIALIDOCIOUSMERCHANTNAME AND MANY MORE WORDS'
  await choose(page, 'Everyday', bankFile('one-bad-row').replace('GREENLEAF GROCERY STORE 0417 LAKEMONT WA,-84.12', `${long},"-9,999,999.99"`).replace('six dollars', long.replaceAll(' ', '')))
  await expect(page.getByRole('heading', { name: '4 new' })).toBeVisible()
  await button(page, 'Change which columns are used').click()
  expect(await faults(page)).toEqual([])
  await button(page, 'Import 4 transactions').click()
  await expect(page.getByRole('heading', { name: 'Imported 4 transactions' })).toBeVisible()
  expect(await faults(page)).toEqual([])
})
