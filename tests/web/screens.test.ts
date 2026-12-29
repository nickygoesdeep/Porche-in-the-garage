import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Ledger } from '../../core/src/types.js'
import { emptyJobFields, readJobFields } from '../../web/src/lib/jobFields.js'
import { freeMoneyTitle, moneyBlocks } from '../../web/src/lib/moneyBlocks.js'
import { starterJobs } from '../../web/src/lib/starterJobs.js'
import { ACCESS_OPTIONS, NEVER } from '../../web/src/lib/accessWords.js'
import { Landing } from '../../web/src/screens/Landing.js'
import { Privacy, Terms } from '../../web/src/screens/Legal.js'
import { account, assign, job, jobTxn, usd } from '../core/build.js'

const ledger = (over: Partial<Ledger>): Ledger => ({ accounts: [], snapshots: [], txns: [], jobs: [], assignments: [], ...over })
const checking = account('checking', 'checking', usd(1000))

it('the landing page says so when no database is set up', () => {
  const page = renderToStaticMarkup(createElement(Landing, { db: null, error: null }))
  expect(page).toContain('Sign-in is not set up on this site yet.')
  expect(page).not.toContain('Continue with Google')
})

it('the privacy policy names what is kept without being typed in, and what outlives a disconnected AI', () => {
  const page = renderToStaticMarkup(createElement(Privacy))
  expect(page).toContain('how the columns of its bank files are laid out')
  expect(page).toContain('a random number for your calendar reminder')
  expect(page).toMatch(/This stays after you disconnect it.+until you delete your account/)
})

it('the privacy policy names everything kept in the browser, and until when', () => {
  const page = renderToStaticMarkup(createElement(Privacy))
  expect(page).toMatch(/what you typed in setup but haven&#x27;t saved, and which balances you said match your bank.+until you close the tab or sign out/)
  expect(page).toMatch(/Your answer about this device&#x27;s timezone.+until you sign out/)
})

it('choosing to let an AI suggest says that nothing changes until they approve it, and nowhere that it makes changes', () => {
  const option = ACCESS_OPTIONS.find(({ value }) => value === 'suggest')!
  expect(option.label).toBe('Can look and suggest')
  expect(option.hint).toBe(
    'It can also suggest purchases, jobs, a promise, moving money between jobs, and which job a purchase was for. Nothing changes until you approve it here, and you can undo it afterwards.',
  )
  expect(NEVER).toContain("it can't change your money by itself, move real money, finish a check-in")
  for (const screen of [Privacy, Terms]) expect(renderToStaticMarkup(createElement(screen))).not.toMatch(/make\s+changes/)
})

describe('where the money stands', () => {
  it('has a different line for free, placed, over-assigned and no money', () => {
    const jobs = [job('rent')]
    expect(freeMoneyTitle(ledger({ accounts: [checking], jobs }))).toBe('$1,000 has no job yet')
    expect(freeMoneyTitle(ledger({ accounts: [checking], jobs, assignments: [assign(null, 'rent', usd(1000))] }))).toBe('Every dollar has a job')
    expect(freeMoneyTitle(ledger({ accounts: [checking], jobs, assignments: [assign(null, 'rent', usd(1200))] }))).toBe(
      "You've assigned $200 more than you have",
    )
    expect(freeMoneyTitle(ledger({}))).toBe('No money to give a job yet')
  })

  it('draws only jobs holding money, and names overspent ones apart', () => {
    const l = ledger({
      accounts: [checking],
      jobs: [job('rent'), job('dining'), job('empty')],
      assignments: [assign(null, 'rent', usd(400))],
      txns: [jobTxn('checking', 'dining', usd(-38))],
    })
    const { items, overspent } = moneyBlocks(l)
    expect(items.map((i) => [i.label, i.amount])).toEqual([['rent', usd(400)], ['No job yet', usd(562)]])
    expect(overspent).toMatchObject([{ job: { id: 'dining' }, by: usd(38) }])
  })
})

describe('starter jobs', () => {
  it('offers one for each debt paid over time, and none already there', () => {
    const l = ledger({
      accounts: [account('Visa', 'card', usd(-500), usd(500)), account('Amex', 'card', usd(-500)), account('Car loan', 'loan', usd(-9000))],
      jobs: [job('g', { name: 'Groceries' }), job('d', { name: 'Old card', kind: 'debt', accountId: 'Car loan' })],
    })
    const names = starterJobs(l).map((s) => s.name)
    expect(names).toContain('Visa debt')
    const smiles = { ...account('long', 'card', usd(-10), usd(10)), name: 'a' + '\u{1F600}'.repeat(60) }
    expect(starterJobs({ ...l, accounts: [smiles] }).at(-1)!.name).toBe(`${smiles.name} debt`)
    for (const absent of ['Amex debt', 'Car loan payments', 'Groceries']) expect(names).not.toContain(absent)
  })
})

describe('readJobFields', () => {
  it('leaves out what was left blank and what the kind has no use for', () => {
    const typed = { name: ' Rent ', due: '2026-02-01' }
    expect(readJobFields(emptyJobFields({ ...typed, kind: 'bill', amount: '1,400' }))).toEqual({
      value: { name: 'Rent', kind: 'bill', target: usd(1400), dueDate: '2026-02-01', repeat: 'monthly', accountId: null },
    })
    expect(readJobFields(emptyJobFields(typed))).toMatchObject({ value: { target: null, dueDate: null, repeat: null } })
    expect(readJobFields(emptyJobFields({ amount: 'lots' }))).toEqual({ errors: { name: expect.any(String), amount: expect.any(String) } })
  })
})
