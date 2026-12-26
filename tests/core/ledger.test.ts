import { describe, expect, it } from 'vitest'
import { accountBalance, canAssign, jobAvailable, summary } from '../../core/src/ledger.js'
import { account, assign, job, jobTxn, ledger, snapshot, transfer, txn, usd, withAssignments, withTxns } from './build.js'

describe('the worked example', () => {
  const start = ledger({
    accounts: [account('checking', 'checking', usd(1000)), account('visa', 'card', 0)],
    jobs: [job('dining')],
    assignments: [assign(null, 'dining', usd(100))],
  })
  const charged = withTxns(start, jobTxn('visa', 'dining', usd(-30)))
  const paid = withTxns(charged, ...transfer('checking', 'visa', usd(30)))
  const overspent = withTxns(paid, jobTxn('checking', 'dining', usd(-108)))

  it.each([
    ['cash 1000, Dining 100', start, 900, 100],
    ['30 on the card', charged, 900, 70],
    ['paying the card 30', paid, 900, 70],
    ['108 more in cash', overspent, 862, -38],
  ])('%s', (_name, l, free, dining) => {
    expect(summary(l).noJobYet).toBe(usd(free))
    expect(jobAvailable(l, 'dining')).toBe(usd(dining))
  })

  it('covering Dining from Shopping gives the money back', () => {
    const before = ledger({
      accounts: [account('checking', 'checking', usd(1070))],
      jobs: [job('dining'), job('shopping')],
      assignments: [assign(null, 'dining', usd(70)), assign(null, 'shopping', usd(100))],
      txns: [jobTxn('checking', 'dining', usd(-108))],
    })
    expect(summary(before)).toMatchObject({ cash: usd(962), noJobYet: usd(862) })
    const after = withAssignments(before, assign('shopping', 'dining', usd(38)))
    expect(summary(after).noJobYet).toBe(usd(900))
    expect(jobAvailable(after, 'dining')).toBe(0)
    expect(jobAvailable(after, 'shopping')).toBe(usd(62))
  })
})

describe('summary', () => {
  it('adds up every kind of account', () => {
    const l = ledger({
      accounts: [
        account('checking', 'checking', usd(1000)),
        account('savings', 'savings', usd(500)),
        account('wallet', 'cash', usd(20)),
        account('visa', 'card', usd(-300), usd(200)),
        account('car', 'loan', usd(-9000)),
        account('fund', 'investment', usd(4000)),
      ],
      jobs: [job('rent')],
      assignments: [assign(null, 'rent', usd(400))],
    })
    expect(summary(l)).toEqual({
      cash: usd(1520),
      cardNew: usd(100),
      spendable: usd(1420),
      noJobYet: usd(1020),
      netWorth: usd(-3780),
    })
  })

  it('is all zeros for an empty ledger', () => {
    expect(summary(ledger())).toEqual({ cash: 0, cardNew: 0, spendable: 0, noJobYet: 0, netWorth: 0 })
  })

  it('ignores imported history', () => {
    const l = ledger({
      accounts: [account('checking', 'checking', usd(1000)), account('visa', 'card', usd(-500), usd(500))],
      jobs: [job('dining')],
      assignments: [assign(null, 'dining', usd(100))],
    })
    const old = { date: '2025-12-15', counted: false }
    const imported = withTxns(
      l,
      jobTxn('checking', 'dining', usd(-40), old),
      txn('checking', usd(2000), old),
      txn('visa', usd(75), { ...old, debtPortion: usd(75) }),
    )
    expect(summary(imported)).toEqual(summary(l))
    expect(jobAvailable(imported, 'dining')).toBe(usd(100))
  })

  it('takes a purchase with no job out of free money, and adds income to it', () => {
    const l = ledger({
      accounts: [account('checking', 'checking', usd(100))],
      txns: [jobTxn('checking', null, usd(-30)), txn('checking', usd(500))],
    })
    expect(summary(l).noJobYet).toBe(usd(570))
  })

  it('still holds the money of an archived job', () => {
    const l = ledger({
      accounts: [account('checking', 'checking', usd(100))],
      jobs: [job('trip', { archived: true })],
      assignments: [assign(null, 'trip', usd(60))],
    })
    expect(summary(l).noJobYet).toBe(usd(40))
  })
})

describe('jobAvailable', () => {
  it('counts only its own share of a split purchase', () => {
    const l = ledger({
      accounts: [account('checking', 'checking', usd(1000))],
      jobs: [job('groceries'), job('home')],
      assignments: [assign(null, 'groceries', usd(100)), assign(null, 'home', usd(50)), assign('home', null, usd(5))],
      txns: [
        txn('checking', usd(-80), {
          splits: [
            { jobId: 'groceries', amount: usd(-60) },
            { jobId: 'home', amount: usd(-20) },
          ],
        }),
      ],
    })
    expect(jobAvailable(l, 'groceries')).toBe(usd(40))
    expect(jobAvailable(l, 'home')).toBe(usd(25))
  })
})

describe('tracked accounts', () => {
  const base = ledger({
    accounts: [account('checking', 'checking', usd(2000)), account('fund', 'investment', usd(4000))],
    jobs: [job('investing')],
    assignments: [assign(null, 'investing', usd(500))],
  })

  it('investing 500 leaves net worth alone and spends the job', () => {
    const after = withTxns(
      base,
      ...transfer('checking', 'fund', usd(500), { fromSplits: [{ jobId: 'investing', amount: usd(-500) }] }),
    )
    expect(summary(after).netWorth).toBe(summary(base).netWorth)
    expect(accountBalance(after, 'fund')).toBe(usd(4500))
    expect(jobAvailable(after, 'investing')).toBe(0)
    expect(summary(after).noJobYet).toBe(summary(base).noJobYet)
  })

  it('a later snapshot replaces what came before it', () => {
    const l = {
      ...withTxns(base, txn('fund', usd(500), { date: '2026-02-01' })),
      snapshots: [snapshot('fund', usd(4700), '2026-03-01'), snapshot('fund', usd(4100), '2026-01-15')],
    }
    expect(accountBalance(l, 'fund')).toBe(usd(4700))
    expect(accountBalance(withTxns(l, txn('fund', usd(200), { date: '2026-03-02' })), 'fund')).toBe(usd(4900))
  })

  it('on the snapshot date, only rows created after it are added', () => {
    const l = { ...base, snapshots: [snapshot('fund', usd(4700), '2026-03-01', '2026-03-01T12:00:00+00:00')] }
    const at = (createdAt: string) => txn('fund', usd(200), { date: '2026-03-01', createdAt })
    expect(accountBalance(withTxns(l, at('2026-03-01T11:59:59Z')), 'fund')).toBe(usd(4700))
    expect(accountBalance(withTxns(l, at('2026-03-01T12:00:00.500Z')), 'fund')).toBe(usd(4900))
    // 13:30+02:00 is 11:30Z, before the snapshot, though it sorts after it as text.
    expect(accountBalance(withTxns(l, at('2026-03-01T13:30:00+02:00')), 'fund')).toBe(usd(4700))
  })

  it('of two snapshots on one date, the later entry wins', () => {
    const l = {
      ...base,
      snapshots: [
        snapshot('fund', usd(4800), '2026-03-01', '2026-03-01T15:00:00Z'),
        snapshot('fund', usd(4700), '2026-03-01', '2026-03-01T12:00:00Z'),
      ],
    }
    expect(accountBalance(l, 'fund')).toBe(usd(4800))
  })

  it('a balance dated before the start date is history, not the current balance', () => {
    const l = ledger({
      accounts: [{ ...account('house', 'property', usd(300_000)), startDate: '2026-06-01' }],
      snapshots: [snapshot('house', usd(280_000), '2026-01-01')],
    })
    expect(accountBalance(l, 'house')).toBe(usd(300_000))
    const onStart = { ...l, snapshots: [...l.snapshots, snapshot('house', usd(305_000), '2026-06-01')] }
    expect(accountBalance(onStart, 'house')).toBe(usd(305_000))
  })

  it('snapshots never touch a spendable account', () => {
    const l = { ...base, snapshots: [snapshot('checking', usd(9999), '2026-03-01')] }
    expect(accountBalance(l, 'checking')).toBe(usd(2000))
  })

  it('refuses an account that is not in the ledger', () => {
    expect(() => accountBalance(base, 'nope')).toThrow('Unknown account')
  })
})

describe('canAssign', () => {
  // Free money is exactly 0: 100 of cash left, all of it in Rent, and Dining 38 overspent.
  const tight = ledger({
    accounts: [account('checking', 'checking', usd(138))],
    jobs: [job('rent'), job('dining'), job('empty')],
    assignments: [assign(null, 'rent', usd(100))],
    txns: [jobTxn('checking', 'dining', usd(-38))],
  })

  it('starts from zero free money', () => expect(summary(tight).noJobYet).toBe(0))

  it.each([
    ['covering an overspent job', null, 'dining', usd(38), true],
    ['one cent more than the overspending', null, 'dining', usd(38) + 1, false],
    ['one cent to a job at zero', null, 'empty', 1, false],
    ['moving between jobs', 'rent', 'empty', usd(100), true],
    ['taking more than a job has', 'rent', 'empty', usd(100) + 1, false],
    ['taking from an overspent job', 'dining', 'empty', 1, false],
    ['giving money back', 'rent', null, usd(10), true],
    ['zero', 'rent', 'empty', 0, false],
    ['a negative amount', 'rent', 'empty', -100, false],
    ['a fraction of a cent', 'rent', 'empty', 10.5, false],
    ['not a number', 'rent', 'empty', NaN, false],
    ['a job to itself', 'rent', 'rent', 100, false],
    ['nowhere to nowhere', null, null, 100, false],
  ])('%s', (_name, fromJobId, toJobId, amount, allowed) => {
    expect(canAssign(tight, { fromJobId, toJobId, amount })).toBe(allowed)
  })

  it('allows using up free money exactly', () => {
    const l = ledger({ accounts: [account('checking', 'checking', usd(10))], jobs: [job('rent')] })
    expect(canAssign(l, { fromJobId: null, toJobId: 'rent', amount: usd(10) })).toBe(true)
    expect(canAssign(l, { fromJobId: null, toJobId: 'rent', amount: usd(10) + 1 })).toBe(false)
  })

  it('when too much is assigned, still allows moves that do not make it worse', () => {
    const l = withTxns(tight, jobTxn('checking', null, usd(-20)))
    expect(summary(l).noJobYet).toBe(usd(-20))
    expect(canAssign(l, { fromJobId: 'rent', toJobId: null, amount: usd(5) })).toBe(true)
    expect(canAssign(l, { fromJobId: 'rent', toJobId: 'empty', amount: usd(5) })).toBe(true)
    expect(canAssign(l, { fromJobId: null, toJobId: 'empty', amount: 1 })).toBe(false)
  })
})
