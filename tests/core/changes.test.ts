import { describe, expect, it } from 'vitest'
import { effects, rowsOfImport, withEdit, withNew, withoutImport, withoutTxns } from '../../core/src/changes.js'
import { accountBalance, jobAvailable } from '../../core/src/ledger.js'
import { account, assign, job, jobTxn, ledger, transfer, txn, usd } from './build.js'

const rent = job('rent', { kind: 'bill', target: usd(100), dueDate: '2026-01-05', repeat: 'monthly' })
const paid = jobTxn('checking', 'rent', usd(-100), { id: 'paid', date: '2026-01-05' })
const world = (...txns: ReturnType<typeof txn>[]) =>
  ledger({
    accounts: [account('checking', 'checking', usd(1000)), account('savings', 'savings', 0)],
    jobs: [rent, job('dining')],
    assignments: [assign(null, 'rent', usd(100)), assign(null, 'dining', usd(30))],
    txns,
  })

describe('effects', () => {
  it('names bills whose next due date moves', () => {
    const l = world(paid)
    expect(effects(l, withoutTxns(l, ['paid'])).bills).toEqual([{ jobId: 'rent', from: '2026-02-05', to: '2026-01-05' }])
    expect(effects(l, l)).toEqual({ bills: [], overspent: [], archived: [] })
  })

  it('names jobs that end up overspent, only if it is by more than before', () => {
    const over = withNew(world(), { accountId: 'checking', date: '2026-01-06', amount: usd(-38), counted: true, splits: [{ jobId: 'dining', amount: usd(-38) }] })
    expect(effects(world(), over).overspent).toEqual([{ jobId: 'dining', by: usd(8) }])
    expect(effects(over, withNew(over, { accountId: 'checking', date: '2026-01-06', amount: usd(-1), counted: true })).overspent).toEqual([])
  })

  it('names a new job that is overspent from the start', () => {
    const l = { ...world(), jobs: [...world().jobs, job('tires')] }
    const after = withNew(l, { accountId: 'checking', date: '2026-01-06', amount: usd(-9), counted: true, splits: [{ jobId: 'tires', amount: usd(-9) }] })
    expect(effects(world(), after)).toEqual({ bills: [], overspent: [{ jobId: 'tires', by: usd(9) }], archived: [] })
    expect(effects(world(), l).overspent).toEqual([])
  })
})

describe('an archived job', () => {
  it('is named when it gets money, with all that it holds then, and not when it loses some', () => {
    const l = world()
    const closed = { ...l, jobs: l.jobs.map((j) => ({ ...j, archived: j.id === 'dining' })) }
    const spent = withNew(closed, { accountId: 'checking', date: '2026-01-06', amount: usd(-20), counted: true, splits: [{ jobId: 'dining', amount: usd(-20) }] })
    expect(effects(spent, closed)).toEqual({ bills: [], overspent: [], archived: [{ jobId: 'dining', holds: usd(30) }] })
    expect(effects(closed, spent).archived).toEqual([])
    // Less overspent is not money in it.
    const over = withNew(closed, { accountId: 'checking', date: '2026-01-06', amount: usd(-50), counted: true, splits: [{ jobId: 'dining', amount: usd(-50) }] })
    expect(effects(withNew(over, { accountId: 'checking', date: '2026-01-06', amount: usd(-5), counted: true, splits: [{ jobId: 'dining', amount: usd(-5) }] }), over).archived).toEqual([])
  })
})

describe('a ledger with a change made', () => {
  it('counts a new or moved row only after its account started, or on that day when told to', () => {
    const add = (date: string, counted: boolean) => accountBalance(withNew(world(), { accountId: 'checking', date, amount: usd(-10), counted }), 'checking')
    expect([add('2025-12-31', true), add('2026-01-01', false), add('2026-01-01', true), add('2026-01-02', false)]).toEqual([
      usd(1000), usd(1000), usd(990), usd(990),
    ])
    expect(accountBalance(withEdit(world(paid), 'paid', { date: '2025-12-30' }), 'checking')).toBe(usd(1000))
    expect(jobAvailable(withEdit(world(paid), 'paid', { amount: usd(-90), splits: [{ jobId: 'dining', amount: usd(-90) }] }), 'rent')).toBe(usd(100))
  })

  it('without an import: its rows go, and the other half of a transfer stays as an ordinary row', () => {
    const [out, back] = transfer('checking', 'savings', usd(50))
    const l = world({ ...out!, importBatchId: 'b' }, back!, { ...paid, importBatchId: 'b' }, txn('checking', usd(-1)))
    expect(rowsOfImport(l, 'b')).toHaveLength(2)
    const after = withoutImport(l, 'b')
    expect(after.txns).toHaveLength(2)
    expect(after.txns.find((t) => t.id === back!.id)).toMatchObject({ transferId: null, confirmed: false, splits: [{ jobId: null, amount: usd(50) }] })
  })
})
