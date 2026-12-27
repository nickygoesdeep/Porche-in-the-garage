import { describe, expect, it } from 'vitest'
import { withEdit, withNew } from '../../core/src/changes.js'
import type { Ledger, Snapshot } from '../../core/src/types.js'
import { sameDayBalances } from '../../web/src/lib/sameDayBalances.js'
import { account, ledger, txn, usd, withTxns } from '../core/build.js'

const DAY = '2026-01-20'
const typed = (accountId: string, balance: number, over: Partial<Snapshot> = {}): Snapshot => ({
  accountId, date: DAY, balance, createdAt: '2026-01-20T12:00:00.000Z', ...over,
})
const l = (...snapshots: Snapshot[]): Ledger => ({
  ...ledger({ accounts: [account('checking', 'checking', usd(1000)), account('loan', 'loan', usd(-900)), account('fund', 'investment', usd(50))] }), snapshots,
})
const pay = (before: Ledger, accountId = 'loan', date = DAY) =>
  sameDayBalances(before, withNew(before, { accountId: 'checking', date, amount: usd(-100) }, { accountId, date, amount: usd(100) })).map((b) => [b.account.id, b.becomes])

describe('a transfer dated the day a balance was entered', () => {
  it('says what a loan or an investment becomes', () => {
    expect(pay(l(typed('loan', usd(-500))))).toEqual([['loan', "you'll owe $400"]])
    expect(pay(l(typed('fund', usd(2000))), 'fund')).toEqual([['fund', 'it becomes $2,100']])
    expect(pay(l(typed('loan', usd(-60))))).toEqual([['loan', 'it becomes $40 in credit']])
  })
  it('says nothing when the balance is from another day, or there is none', () => {
    expect(pay(l())).toEqual([])
    expect(pay(l(typed('loan', usd(-500), { date: '2026-01-19' })))).toEqual([])
    expect(pay(l(typed('loan', usd(-500)), typed('loan', usd(-300), { date: '2026-01-21' })))).toEqual([])
  })
  it('says nothing of an older row changed that was there before the balance', () => {
    const at = (createdAt: string) => {
      const row = txn('loan', usd(100), { date: DAY, createdAt })
      const before = withTxns(l(typed('loan', usd(-500))), row)
      return sameDayBalances(before, withEdit(before, row.id, { amount: usd(150) })).map((b) => b.becomes)
    }
    expect(at('2026-01-20T11:00:00.000Z')).toEqual([])
    expect(at('2026-01-20T13:00:00.000Z')).toEqual(["you'll owe $350"])
  })
})
