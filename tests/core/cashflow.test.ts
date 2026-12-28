import { describe, expect, it } from 'vitest'
import { cashFlow, pairsInFlow } from '../../core/src/cashflow.js'
import { transfersToSuggest } from '../../core/src/review.js'
import { account, jobTxn, ledger, transfer, txn, usd } from './build.js'

const accounts = [account('checking', 'checking', usd(1000)), account('visa', 'card', 0), account('loan', 'loan', usd(-900))]
const flow = (...txns: ReturnType<typeof txn>[]) => cashFlow(ledger({ accounts, txns }))

describe('cashFlow', () => {
  it('adds up each month, newest first, with refunds as money in', () => {
    const rows = flow(
      txn('checking', usd(2150), { date: '2026-01-02' }),
      jobTxn('checking', 'dining', usd(-38.5), { date: '2026-01-31' }),
      jobTxn('visa', 'dining', usd(-61.5), { date: '2026-01-31' }),
      jobTxn('visa', 'dining', usd(20), { date: '2026-02-01' }),
      txn('checking', usd(-50), { date: '2026-02-28' }),
    )
    expect(rows).toEqual([
      { month: '2026-02', moneyIn: usd(20), moneyOut: usd(50), difference: usd(-30) },
      { month: '2026-01', moneyIn: usd(2150), moneyOut: usd(100), difference: usd(2050) },
    ])
  })

  it('leaves out moves between own accounts, balance adjustments, starting balances and accounts only tracked', () => {
    expect(flow()).toEqual([])
    expect(flow(...transfer('checking', 'visa', usd(300)), ...transfer('checking', 'loan', usd(100)))).toEqual([])
    expect(flow(txn('checking', usd(-12), { adjustment: true }), txn('loan', usd(-9)))).toEqual([])
    expect(flow(...transfer('checking', 'visa', usd(300)), txn('checking', usd(-5))).map((m) => m.moneyOut)).toEqual([usd(5)])
  })

  it('leaves out a card payment once its two sides are joined, in history too', () => {
    const past = { date: '2025-11-10', counted: false }
    const bought = txn('visa', usd(-500), past)
    const [out, back] = [txn('checking', usd(-500), { ...past, id: 'out' }), txn('visa', usd(500), { ...past, id: 'in' })]
    const pairs = transfersToSuggest(ledger({ accounts, txns: [bought, out, back] }), [])
    expect(pairs.map((p) => [p.out.id, p.in.id])).toEqual([['out', 'in']])
    expect(flow(bought, { ...out, transferId: 't' }, { ...back, transferId: 't' })).toEqual([{ month: '2025-11', moneyIn: 0, moneyOut: usd(500), difference: usd(-500) }])
  })

  it('counts history from before an account started, and shows a month with nothing in it', () => {
    const old = txn('checking', usd(-40), { date: '2025-11-30', counted: false })
    expect(flow(old, txn('checking', usd(-5), { date: '2026-01-04' })).map((m) => [m.month, m.moneyOut])).toEqual([
      ['2026-01', usd(5)], ['2025-12', 0], ['2025-11', usd(40)],
    ])
  })

  it('knows which possible transfers are in the totals: a pair of accounts only tracked is in none', () => {
    const l = ledger({ accounts: [...accounts, account('fund', 'investment', usd(500)), account('savings', 'savings', 0)] })
    const pair = (from: string, to: string, date: string) => ({ out: txn(from, usd(-70), { date }), in: txn(to, usd(70), { date }) })
    const [everyday, half, tracked] = [pair('checking', 'savings', '2026-01-31'), pair('checking', 'loan', '2026-02-01'), pair('fund', 'loan', '2026-02-02')]
    expect(pairsInFlow(l, [everyday, half, tracked])).toEqual([everyday, half])
    expect(pairsInFlow(l, [everyday, half, tracked], '2026-02')).toEqual([half])
    // Only the side that is counted says which month it is in.
    const across = { out: txn('checking', usd(-70), { date: '2026-01-31' }), in: txn('loan', usd(70), { date: '2026-02-01' }) }
    expect(pairsInFlow(l, [across], '2026-02')).toEqual([])
  })
})
