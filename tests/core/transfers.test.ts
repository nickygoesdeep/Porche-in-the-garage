import { describe, expect, it } from 'vitest'
import { carriedDebt, jobAvailable, summary } from '../../core/src/ledger.js'
import { availableFrom, cardCreditPart, planTransfer, transferSplits } from '../../core/src/transfers.js'
import type { Ledger } from '../../core/src/types.js'
import { account, assign, job, jobTxn, ledger, transfer, txn, usd, withTxns } from './build.js'

/** Visa owes $500, $300 of it over time. */
const world = (over: Partial<Ledger> = {}) =>
  ledger({
    accounts: [
      account('checking', 'checking', usd(1000)), account('savings', 'savings', 0), account('visa', 'card', usd(-500), usd(300)),
      account('amex', 'card', 0), account('loan', 'loan', usd(-9000)), account('fund', 'investment', 0),
    ],
    jobs: [job('visaDebt', { kind: 'debt', accountId: 'visa' }), job('loanDebt', { kind: 'debt', accountId: 'loan' }), job('dining')],
    ...over,
  })
const plan = (from: string, to: string, dollars: number, date = '2026-01-10', l = world()) =>
  planTransfer(l, { fromAccountId: from, toAccountId: to, amount: usd(dollars), date })

describe('planTransfer', () => {
  it('pays a card’s new charges first, then the old balance from its debt job', () => {
    expect(plan('checking', 'visa', 150)).toEqual({ outDebtPortion: 0, inDebtPortion: 0, spending: 0, jobs: 'none' })
    const beyond = plan('checking', 'visa', 350)
    expect(beyond).toEqual({ outDebtPortion: 0, inDebtPortion: usd(150), spending: usd(150), jobs: { debtOf: 'visa' } })
    expect(transferSplits(world(), beyond, usd(350), null)).toEqual([
      { jobId: 'visaDebt', amount: usd(-150) }, { jobId: null, amount: usd(-200) },
    ])
    expect(transferSplits(world({ jobs: [] }), beyond, usd(350), null)).toEqual([{ jobId: null, amount: usd(-350) }])
    // More than is owed is a credit on the card, not debt.
    expect(plan('checking', 'visa', 600).inDebtPortion).toBe(usd(300))
  })

  it('keeps the equation true: only the debt part comes out of the debt job', () => {
    const l = world({ assignments: [assign(null, 'visaDebt', usd(200))] })
    const p = plan('checking', 'visa', 350, '2026-01-10', l)
    const after = withTxns(l, ...transfer('checking', 'visa', usd(350), { toDebtPortion: p.inDebtPortion, fromSplits: transferSplits(l, p, usd(350), null) }))
    expect(summary(after).noJobYet).toBe(summary(l).noJobYet)
    expect([jobAvailable(after, 'visaDebt'), carriedDebt(after, 'visa')]).toEqual([usd(50), usd(150)])
  })

  it('goes by what the card owed on the day, and can leave out a row being replaced', () => {
    const l = withTxns(world(), txn('visa', usd(-100), { id: 'later', date: '2026-01-20' }))
    expect(plan('checking', 'visa', 350, '2026-01-10', l).inDebtPortion).toBe(usd(150))
    expect(plan('checking', 'visa', 350, '2026-01-20', l).inDebtPortion).toBe(usd(50))
    const without = planTransfer(l, { fromAccountId: 'checking', toAccountId: 'visa', amount: usd(350), date: '2026-01-20' }, { without: ['later'] })
    expect(without.inDebtPortion).toBe(usd(150))
  })

  it('takes the person’s own figure for the debt part', () => {
    const own = planTransfer(world(), { fromAccountId: 'checking', toAccountId: 'visa', amount: usd(350), date: '2026-01-10' }, { debtPart: usd(350) })
    expect(own).toMatchObject({ inDebtPortion: usd(350), spending: usd(350) })
  })

  it('moves carried debt from card to card, and none of it is spending', () => {
    expect(plan('amex', 'visa', 400)).toEqual({ outDebtPortion: usd(-300), inDebtPortion: usd(300), spending: 0, jobs: 'none' })
  })

  it('is spending from any job when the money leaves for an account that is only tracked', () => {
    for (const to of ['loan', 'fund']) expect(plan('checking', to, 90)).toEqual({ outDebtPortion: 0, inDebtPortion: 0, spending: usd(90), jobs: 'any' })
    expect(transferSplits(world(), plan('checking', 'fund', 90), usd(90), 'dining')).toEqual([{ jobId: 'dining', amount: usd(-90) }])
    for (const [from, to] of [['checking', 'savings'], ['loan', 'checking'], ['visa', 'checking'], ['loan', 'fund']] as const) {
      expect(plan(from, to, 90)).toEqual({ outDebtPortion: 0, inDebtPortion: 0, spending: 0, jobs: 'none' })
    }
  })

  it('has no debt part on a card for a day before it started, unless told it counts', () => {
    expect(plan('checking', 'visa', 400, '2025-12-30').inDebtPortion).toBe(0)
    expect(plan('checking', 'visa', 400, '2026-01-01').inDebtPortion).toBe(0)
    const told = planTransfer(world(), { fromAccountId: 'checking', toAccountId: 'visa', amount: usd(400), date: '2026-01-01' }, { countsOnStart: true })
    expect(told.inDebtPortion).toBe(usd(200))
  })
})

describe('cardCreditPart', () => {
  it('is what a refund takes off the old balance, which goes to no job', () => {
    const on = (dollars: number, accountId = 'visa') => cardCreditPart(world(), { accountId, amount: usd(dollars), date: '2026-01-10' })
    expect([on(150), on(260), on(260, 'checking'), on(-20)]).toEqual([0, usd(60), 0, 0])
    const l = withTxns(world(), jobTxn('visa', 'dining', usd(-40)))
    expect(cardCreditPart(l, { accountId: 'visa', amount: usd(260), date: '2026-01-10' })).toBe(usd(20))
  })
})

describe('availableFrom', () => {
  it('counts what the rows added to the free money, never more than there is', () => {
    const pay = txn('checking', usd(30))
    const l = withTxns(world(), pay)
    const free = summary(l).noJobYet
    expect(availableFrom(l, [pay])).toBe(usd(30))
    const rest = withTxns(l, txn('checking', usd(10) - free))
    expect(summary(rest).noJobYet).toBe(usd(10))
    expect(availableFrom(rest, [pay])).toBe(usd(10))
  })

  it('counts nothing for money in that the person has since made half of a transfer', () => {
    const [out, into] = transfer('savings', 'checking', usd(30))
    const l = withTxns(world(), out!, into!)
    expect(availableFrom(l, [into!])).toBe(0)
  })
})
