import { describe, expect, it } from 'vitest'
import { billsToSuggest, repeatDismissal, transferDismissal, transfersToSuggest, type Dismissal, type Rule } from '../../core/src/review.js'
import type { Txn } from '../../core/src/types.js'
import { account, job, jobTxn, ledger, txn, usd } from './build.js'

const accounts = [account('checking', 'checking', 0), account('savings', 'savings', 0)]
const out = txn('checking', usd(-200), { id: 'out', date: '2026-01-06' })
const back = txn('savings', usd(200), { id: 'in', date: '2026-01-07' })

describe('transfersToSuggest', () => {
  const ids = (txns: Txn[], dismissed: Dismissal[] = []) => transfersToSuggest(ledger({ accounts, txns }), dismissed).map((p) => [p.out.id, p.in.id])

  it('offers a pair until it is dismissed, and then the next best one', () => {
    expect(ids([out, back])).toEqual([['out', 'in']])
    const other = { ...back, id: 'later', date: '2026-01-09' }
    expect(ids([out, back, other], [transferDismissal('out', 'in')])).toEqual([['out', 'later']])
    expect(ids([out, back], [transferDismissal('out', 'in')])).toEqual([])
  })

  it('never offers a balance adjustment', () => {
    expect(ids([out, { ...back, adjustment: true }])).toEqual([])
  })
})

describe('billsToSuggest', () => {
  const TODAY = '2026-03-20'
  const gym = ['2026-01-15', '2026-02-15', '2026-03-15'].map((date) => txn('checking', usd(-50), { merchant: 'Cedar Gym', date }))
  const names = (over: Parameters<typeof ledger>[0] = {}, rules: Rule[] = [], dismissed: Dismissal[] = []) =>
    billsToSuggest(ledger({ accounts, txns: gym, ...over }), rules, dismissed, TODAY).map((b) => b.merchant)

  it('offers a repeating payment that is not a bill yet', () => {
    expect(billsToSuggest(ledger({ accounts, txns: gym }), [], [], TODAY)).toEqual([
      { merchant: 'Cedar Gym', amount: usd(50), repeat: 'monthly', nextDate: '2026-04-15' },
    ])
  })

  it('not when it already goes to a bill, by its charges, a rule or its name', () => {
    const bill = job('b', { kind: 'bill', name: 'Fitness' })
    expect(names({ jobs: [bill] })).toEqual(['Cedar Gym'])
    expect(names({ jobs: [bill], txns: [...gym.slice(0, 2), jobTxn('checking', 'b', usd(-50), { merchant: 'Cedar Gym', date: '2026-03-15' })] })).toEqual([])
    expect(names({ jobs: [bill] }, [{ id: 'r', merchant: 'CEDAR GYM', jobId: 'b' }])).toEqual([])
    expect(names({ jobs: [{ ...bill, name: 'cedar gym ' }] })).toEqual([])
    const fun = job('f')
    expect(names({ jobs: [fun] }, [{ id: 'r', merchant: 'Cedar Gym', jobId: 'f' }])).toEqual(['Cedar Gym'])
  })

  it('stays dismissed as the price drifts, but another one from the same merchant is still offered', () => {
    const no = repeatDismissal({ merchant: 'CEDAR gym', amount: usd(48), repeat: 'monthly' })
    expect(names({}, [], [no])).toEqual([])
    expect(names({}, [], [{ ...no, amount: usd(9) }])).toEqual(['Cedar Gym'])
    expect(names({}, [], [repeatDismissal({ merchant: 'Cedar Gym', amount: usd(50), repeat: 'weekly' })])).toEqual(['Cedar Gym'])
  })

  it('ignores accounts that are only tracked, and adjustments', () => {
    expect(names({ accounts: [account('checking', 'loan', 0)] })).toEqual([])
    expect(names({ txns: gym.map((t) => ({ ...t, adjustment: true })) })).toEqual([])
  })
})
