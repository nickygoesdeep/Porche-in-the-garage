import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Ledger } from '../../core/src/types.js'
import { emptyJobFields, readJobFields } from '../../web/src/lib/jobFields.js'
import { freeMoneyTitle, moneyBlocks } from '../../web/src/lib/moneyBlocks.js'
import { starterJobs } from '../../web/src/lib/starterJobs.js'
import { Landing } from '../../web/src/screens/Landing.js'
import { account, assign, job, jobTxn, usd } from '../core/build.js'

const ledger = (over: Partial<Ledger>): Ledger => ({ accounts: [], snapshots: [], txns: [], jobs: [], assignments: [], ...over })
const checking = account('checking', 'checking', usd(1000))

it('the landing page says so when no database is set up', () => {
  const page = renderToStaticMarkup(createElement(Landing, { db: null, error: null }))
  expect(page).toContain('Sign-in is not set up on this site yet.')
  expect(page).not.toContain('Continue with Google')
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
