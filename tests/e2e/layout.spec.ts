import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { addAccount, expect, heading, signIn, test } from './fixtures.js'

/** Everything that runs past its edges or is too small to tap. */
const faults = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = []
    if (document.documentElement.scrollWidth > window.innerWidth) found.push('the page is wider than the screen')
    for (const block of document.querySelectorAll<HTMLElement>('.block')) {
      for (const text of block.children) {
        const [inner, outer] = [text.getBoundingClientRect(), block.getBoundingClientRect()]
        // A name cut short with dots is meant to be wider than its space.
        const overflows = !block.classList.contains('cut') && text.scrollWidth > text.clientWidth + 1 && text.clientWidth > 0
        if (overflows || inner.right > outer.right || inner.bottom > outer.bottom) found.push(`spills: ${block.textContent}`)
      }
    }
    for (const target of document.querySelectorAll<HTMLElement>('button, a, select, input')) {
      const { width, height } = (target.closest('label') ?? target).getBoundingClientRect()
      if (width > 0 && (width < 44 || height < 44)) found.push(`small target: ${target.outerHTML.slice(0, 100)}`)
    }
    return found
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
