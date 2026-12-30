import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { faults } from './faults.js'
import { addAccount, expect, heading, signIn, test } from './fixtures.js'

/** Without it a phone lays the page out 980 wide. */
const PHONE = '<meta name="viewport" content="width=device-width">'

test('the checks see an amount cut in two, whatever its sign', async ({ page }) => {
  const amounts = ['$1,234.56', '-$1,234.56', '\u2212$1,234.56', '+$1,234.56']
  await page.setContent(PHONE + amounts.map((a) => `<p style="width: 40px; font: 16px Arial; overflow-wrap: anywhere">${a}</p>`).join(''))
  expect(await faults(page)).toEqual(amounts.map((a) => `an amount cut in two: ${a}`))
})

test('the checks see a small target and a spill outside the main part too', async ({ page }) => {
  await page.setContent(PHONE + '<nav><a href="/" style="display: block; width: 20px; height: 20px">A</a></nav><div class="inset" style="width: 60px"><p style="width: 90px">Words</p></div>')
  const found = await faults(page)
  expect(found.some((f) => f.startsWith('small target: <a'))).toBe(true)
  expect(found).toContain('spills: Words')
})

test('nothing spills and every target is big enough, with long names and uneven amounts', async ({ page }) => {
  await signIn(page)
  await addAccount(page, 'Checking', `Everyday ${'account '.repeat(8)}`.trim(), '1,234,567.89')
  expect(await faults(page)).toEqual([])
  await page.getByRole('button', { name: 'Continue' }).click()
  const amounts = { Groceries: '412.55', Dining: '80', 'Gas and transport': '1200', Fun: '9', 'Emergency fund': '900000', Trip: '150000' }
  for (const [name, amount] of Object.entries(amounts)) {
    const box = page.getByRole('checkbox', { name, exact: true })
    await box.check()
    const item = page.getByRole('listitem').filter({ has: box })
    await item.getByLabel(/^How much/).fill(amount)
  }
  expect(await faults(page)).toEqual([])
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(heading(page, 'Give every dollar a job')).toBeVisible()
  await page.getByRole('button', { name: 'Place them all for me' }).click()
  // The list for screen readers names every job, drawn or not.
  await expect(page.getByRole('list', { name: 'Where your money is' }).getByRole('listitem')).toHaveCount(7)
  expect(await faults(page)).toEqual([])
  await page.getByRole('button', { name: /^Leave/ }).click()
  await page.getByRole('button', { name: 'Finish setup' }).click()
  await expect(page.getByRole('link', { name: 'Accounts' })).toBeVisible()
  expect(await faults(page)).toEqual([])
  await page.getByRole('link', { name: 'Accounts' }).click()
  await expect(heading(page, 'Accounts')).toBeVisible()
  expect(await faults(page)).toEqual([])
})

test('the built site holds nothing of the test backend', () => {
  const site = 'test-results/site'
  const files = readdirSync(site, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
  expect(files.length).toBeGreaterThan(5)
  for (const file of files) {
    const text = readFileSync(join(file.parentPath, file.name), 'latin1')
    expect(/pglite|create policy/i.test(text), file.name).toBe(false)
  }
})

test('reading bank files is fetched only when wanted', () => {
  const files = readdirSync('test-results/site/assets').filter((name) => name.endsWith('.js'))
  const readers = files.filter((name) => readFileSync(join('test-results/site/assets', name), 'utf8').includes('BAD_DELIMITERS'))
  expect(readers).toHaveLength(1)
  expect(readers[0]).toMatch(/^ImportFile/)
})
