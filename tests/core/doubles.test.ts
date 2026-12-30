import { describe, expect, it } from 'vitest'
import { likelyDoubles } from '../../core/src/doubles.js'
import type { Change } from '../../core/src/readChanges.js'
import { account, ledger, txn, usd } from './build.js'

const buy = (date: string, dollars = -12.5, over: object = {}): Change =>
  ({ type: 'add_transaction', accountId: 'checking', date, amount: usd(dollars), description: 'CORNER CAFE', jobId: null, inStart: null, ...over })
const world = (...txns: ReturnType<typeof txn>[]) =>
  ledger({ accounts: [account('checking', 'checking', usd(1000)), account('visa', 'card', 0)], txns })
const there = (id: string, date: string, over: object = {}) => txn('checking', usd(-12.5), { id, date, merchant: 'Corner Cafe', ...over })
/** Which purchase, by suggestion and place, is likely which. */
const found = (all: Record<string, Change[]>, l = world()) =>
  Object.fromEntries([...likelyDoubles(Object.entries(all).map(([id, changes]) => ({ id, changes })), l)].map(([id, those]) => [id, [...those].map(([at, d]) => [at, d.id, d.isWaiting])]))

describe('purchases that may be there already', () => {
  it('are on the same account, of the same amount, within four days, imported or typed in', () => {
    const l = world(there('t', '2026-01-10', { importBatchId: 'b' }))
    for (const date of ['2026-01-06', '2026-01-10', '2026-01-14']) expect(found({ s: [buy(date)] }, l), date).toEqual({ s: [[0, 't', false]] })
    expect(found({ s: [buy('2026-01-05'), buy('2026-01-15'), buy('2026-01-10', -12.51), buy('2026-01-10', 12.5), buy('2026-01-10', -12.5, { accountId: 'visa' })] }, l)).toEqual({})
    expect(found({ s: [buy('2026-01-10')] }, world(there('t', '2026-01-10', { adjustment: true })))).toEqual({})
  })

  it('say what is there, as it is there', () => {
    const [d] = [...likelyDoubles([{ id: 's', changes: [buy('2026-01-10')] }], world(there('t', '2026-01-11'))).get('s')!.values()]
    expect(d).toEqual({ id: 't', isWaiting: false, name: 'Corner Cafe', date: '2026-01-11', amount: usd(-12.5) })
  })

  it('are each used once, by the nearest', () => {
    expect(found({ s: [buy('2026-01-12'), buy('2026-01-10')] }, world(there('t', '2026-01-10')))).toEqual({ s: [[1, 't', false]] })
    expect(found({ a: [buy('2026-01-12')], b: [buy('2026-01-10')] }, world(there('t', '2026-01-10')))).toEqual({ b: [[0, 't', false]] })
  })

  it('can be in another suggestion, and then only the later one says so', () => {
    const twice = { a: [buy('2026-01-10')], b: [buy('2026-01-11')] }
    expect(found(twice)).toEqual({ b: [[0, 'a', true]] })
    expect(found({ ...twice, c: [buy('2026-01-12')] })).toEqual({ b: [[0, 'a', true]], c: [[0, 'b', true]] })
    // Two in one suggestion are two: it listed both.
    expect(found({ a: [buy('2026-01-10'), buy('2026-01-10')] })).toEqual({})
  })

  it('are found among 10,000 for all that can be waiting in good time', () => {
    const l = world(...Array.from({ length: 10_000 }, (_, i) => there(`t${i}`, '2026-01-10')))
    const all = Array.from({ length: 200 }, (_, i) => ({ id: `s${i}`, changes: Array.from({ length: 100 }, () => buy('2026-01-10', -12.5 - (i % 2))) }))
    const from = performance.now()
    likelyDoubles(all, l)
    expect(performance.now() - from).toBeLessThan(1_000)
  })
})
