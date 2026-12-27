import { describe, expect, it } from 'vitest'
import { needsCheck, needsJob } from '../../core/src/activity.js'
import type { Txn } from '../../core/src/types.js'
import { account, jobTxn, ledger, transfer, txn } from './build.js'

const l = ledger({ accounts: [account('checking', 'checking', 0), account('fund', 'investment', 0)] })
const asks = (t: Txn) => [needsJob(l, t), needsCheck(l, t)]

describe('what still needs the person', () => {
  it('a purchase with any part that has no job', () => {
    expect(asks(txn('checking', -500))).toEqual([true, true])
    expect(asks(txn('checking', -500, { splits: [{ jobId: 'dining', amount: -300 }, { jobId: null, amount: -200 }] }))).toEqual([true, true])
    expect(asks(jobTxn('checking', 'dining', -500))).toEqual([false, false])
  })

  it('anything not confirmed is to check, and money in never needs a job', () => {
    expect(asks(jobTxn('checking', 'dining', -500, { confirmed: false }))).toEqual([false, true])
    expect(asks(txn('checking', 500, { confirmed: false }))).toEqual([false, true])
    expect(asks(txn('checking', 500))).toEqual([false, false])
  })

  it('not history, transfers, adjustments or accounts whose money has no jobs', () => {
    const [out] = transfer('checking', 'fund', 500)
    for (const t of [out!, txn('checking', -500, { counted: false }), txn('checking', -500, { adjustment: true }), txn('fund', -500)]) {
      expect(asks({ ...t, confirmed: false })).toEqual([false, false])
    }
  })
})
