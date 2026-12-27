import { describe, expect, it } from 'vitest'
import { balanceCorrection, netWorthHistory } from '../../core/src/balances.js'
import { accountBalance, carriedDebt, summary } from '../../core/src/ledger.js'
import type { Account, Cents, Ledger, Txn } from '../../core/src/types.js'
import { account, txn, usd } from './build.js'

const ledger = (accounts: Account[], txns: Txn[] = []): Ledger => ({ accounts, txns, snapshots: [], jobs: [], assignments: [] })

/** The ledger once a correction has been saved as a transaction with no job. */
function corrected(l: Ledger, accountId: string, balance: Cents): Ledger {
  const { amount, debtPortion } = balanceCorrection(l, accountId, balance)
  return { ...l, txns: [...l.txns, txn(accountId, amount, { debtPortion })] }
}

describe('balanceCorrection', () => {
  it('is the difference, and nothing when the balance is already right', () => {
    const l = ledger([account('checking', 'checking', usd(100))])
    expect(balanceCorrection(l, 'checking', usd(80))).toEqual({ amount: usd(-20), debtPortion: 0 })
    expect(balanceCorrection(l, 'checking', usd(100))).toEqual({ amount: 0, debtPortion: 0 })
  })

  it('counts a card owing more as new charges', () => {
    const after = corrected(ledger([account('visa', 'card', usd(-500), usd(500))]), 'visa', usd(-600))
    expect(accountBalance(after, 'visa')).toBe(usd(-600))
    expect(carriedDebt(after, 'visa')).toBe(usd(500))
    expect(summary(after).cardNew).toBe(usd(100))
  })

  it('takes a card owing less off new charges first, then off the old balance', () => {
    const l = ledger([account('visa', 'card', usd(-500), usd(400))])
    expect(balanceCorrection(l, 'visa', usd(-350))).toEqual({ amount: usd(150), debtPortion: usd(50) })
    expect(carriedDebt(corrected(l, 'visa', usd(-350)), 'visa')).toBe(usd(350))
    expect(balanceCorrection(l, 'visa', usd(20))).toEqual({ amount: usd(520), debtPortion: usd(400) })
  })
})

describe('netWorthHistory', () => {
  it('is empty without accounts and one figure on the first day', () => {
    expect(netWorthHistory(ledger([]), '2026-03-10')).toEqual([])
    expect(netWorthHistory(ledger([account('checking', 'checking', usd(100))]), '2026-01-01')).toEqual([
      { date: '2026-01-01', netWorth: usd(100) },
    ])
  })

  it('has the first day, each month end and today, each from what was dated up to then', () => {
    const l: Ledger = {
      ...ledger(
        [account('checking', 'checking', usd(100)), { ...account('house', 'property', usd(1000)), startDate: '2026-02-15' }],
        [txn('checking', usd(-30), { date: '2026-02-01' }), txn('checking', usd(5), { date: '2026-03-10' })],
      ),
      snapshots: [{ accountId: 'house', date: '2026-03-05', balance: usd(1200), createdAt: '2026-03-05T12:00:00Z' }],
    }
    expect(netWorthHistory(l, '2026-03-10')).toEqual([
      { date: '2026-01-01', netWorth: usd(100) },
      { date: '2026-01-31', netWorth: usd(100) },
      { date: '2026-02-28', netWorth: usd(1070) },
      { date: '2026-03-10', netWorth: usd(1275) },
    ])
    expect(netWorthHistory(l, '2026-03-10').at(-1)!.netWorth).toBe(summary(l).netWorth)
  })
})
