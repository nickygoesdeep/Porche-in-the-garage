import { describe, expect, it } from 'vitest'
import { carriedDebt, jobAvailable, summary } from '../../core/src/ledger.js'
import type { Txn } from '../../core/src/types.js'
import { confirmJobs, giveJob, inSteps, withJobs } from '../../web/src/lib/giveJob.js'
import { account, assign, job, jobTxn, ledger, txn, usd, withTxns } from '../core/build.js'

/** $1,000 in checking, $100 of it for Dining. The Visa owes $500, all of it old. */
const l = ledger({
  accounts: [account('checking', 'checking', usd(1000)), account('visa', 'card', usd(-500), usd(500))],
  jobs: [job('dining'), job('rent')],
  assignments: [assign(null, 'dining', usd(100))],
})
const refund = jobTxn('visa', 'dining', usd(50), { id: 'refund', merchant: 'Corner Cafe', confirmed: false })
const holds = (rows: Txn[], given: ReturnType<typeof giveJob>) => {
  const after = withJobs(withTxns(l, ...rows), given)
  return { dining: jobAvailable(after, 'dining'), free: summary(after).noJobYet, old: carriedDebt(after, 'visa') }
}

it('sends thousands of rows in steps of at most 500, in the order they were worked out', () => {
  const given = (n: number) => giveJob(l, Array.from({ length: n }, (_, i) => txn('checking', -100, { id: `t${i}` })), 'dining')
  expect(inSteps(given(1)).map((s) => s.length)).toEqual([1])
  expect(inSteps(given(1000)).map((s) => s.length)).toEqual([500, 500])
  expect(inSteps(given(1001)).map((s) => s.length)).toEqual([500, 500, 1])
  expect(inSteps(given(1001)).flat()).toEqual(given(1001))
})

describe('saying that jobs already chosen are right', () => {
  it('saves a card refund as choosing the same job by hand does: what comes off the old balance is for no job', () => {
    const all = withTxns(l, refund)
    const { given, toOpen } = confirmJobs(all, [refund])
    expect(toOpen).toEqual([])
    expect(given).toEqual(giveJob(all, [refund], 'dining'))
    expect(given).toMatchObject([{ debtPortion: usd(50), splits: [{ jobId: null, amount: usd(50) }] }])
    expect(holds([refund], given)).toEqual({ dining: usd(100), free: usd(900), old: usd(450) })
  })

  it('works out refunds from different merchants one after the other, whatever order they come in', () => {
    const visa = { accounts: [account('visa', 'card', usd(-500), usd(400))] }
    const first = jobTxn('visa', 'dining', usd(80), { id: 'first', confirmed: false, date: '2026-01-03' })
    const second = jobTxn('visa', 'rent', usd(50), { id: 'second', confirmed: false, date: '2026-01-04' })
    const { given } = confirmJobs(withTxns({ ...l, ...visa }, first, second), [second, first])
    expect(given.map((g) => [g.txn.id, g.debtPortion, g.splits])).toEqual([
      ['first', 0, [{ jobId: 'dining', amount: usd(80) }]],
      ['second', usd(30), [{ jobId: 'rent', amount: usd(20) }, { jobId: null, amount: usd(30) }]],
    ])
  })

  it('works out a refund again when an earlier charge takes over what it paid off', () => {
    // An assistant added the refund with all of it off the old balance. Then a charge from before it was imported.
    const back = txn('visa', usd(50), { id: 'back', confirmed: false, debtPortion: usd(50), date: '2026-01-04' })
    const bought = jobTxn('visa', 'rent', usd(-50), { id: 'bought', confirmed: false, date: '2026-01-03' })
    const later = jobTxn('visa', 'dining', usd(50), { id: 'later', confirmed: false, date: '2026-01-05' })
    const { given } = confirmJobs(withTxns(l, back, bought, later), [back, bought, later])
    expect(given.map((g) => [g.txn.id, g.debtPortion, g.splits])).toEqual([
      ['bought', 0, [{ jobId: 'rent', amount: usd(-50) }]],
      ['back', 0, [{ jobId: null, amount: usd(50) }]],
      ['later', usd(50), [{ jobId: null, amount: usd(50) }]],
    ])
  })

  it('leaves a split as it is, unless part of it belongs to the old balance: that has to be opened', () => {
    const parts = [{ jobId: 'dining', amount: usd(-10) }, { jobId: 'rent', amount: usd(-5) }]
    const bought = txn('checking', usd(-15), { id: 'bought', confirmed: false, splits: parts })
    const back = txn('visa', usd(15), { id: 'back', confirmed: false, splits: parts.map((p) => ({ ...p, amount: -p.amount })) })
    const { given, toOpen } = confirmJobs(withTxns(l, bought, back), [bought, back])
    expect(given).toEqual([{ txn: bought, splits: parts, debtPortion: 0 }])
    expect(toOpen).toEqual([back])
  })
})
