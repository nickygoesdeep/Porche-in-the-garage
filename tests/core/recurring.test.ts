import { describe, expect, it } from 'vitest'
import { findRepeats as findRepeatsAsOf } from '../../core/src/recurring.js'
import type { Txn } from '../../core/src/types.js'
import { txn } from './build.js'

/** On the day of the last charge, so nothing is stale. */
const findRepeats = (txns: Txn[]) => findRepeatsAsOf(txns, txns.map((t) => t.date).toSorted().at(-1)!)

const charges = (merchant: string, ...list: [date: string, cents: number][]): Txn[] =>
  list.map(([date, cents]) => txn('checking', -cents, { merchant, date }))
const same = (merchant: string, cents: number, ...dates: string[]) =>
  charges(merchant, ...dates.map((d): [string, number] => [d, cents]))

describe('findRepeats', () => {
  it('finds a monthly bill from three similar charges, using the latest', () => {
    const txns = charges('Cedar Gym', ['2026-01-15', 5000], ['2026-02-14', 5200], ['2026-03-16', 5500])
    const expected = [{ merchant: 'Cedar Gym', amount: 5500, repeat: 'monthly', nextDate: '2026-04-16' }]
    expect(findRepeats(txns)).toEqual(expected)
    expect(findRepeats(txns.toReversed())).toEqual(expected)
  })

  it('needs three charges within 10% of each other', () => {
    expect(findRepeats(same('Cedar Gym', 5000, '2026-01-15', '2026-02-14'))).toEqual([])
    expect(findRepeats(charges('Cedar Gym', ['2026-01-15', 5000], ['2026-02-14', 5200], ['2026-03-16', 5501]))).toEqual([])
  })

  it.each([
    ['weekly', ['2026-01-01', '2026-01-07', '2026-01-15'], '2026-01-22'],
    ['biweekly', ['2026-01-01', '2026-01-13', '2026-01-29'], '2026-02-12'],
    ['monthly', ['2026-01-31', '2026-02-28', '2026-03-31'], '2026-04-30'],
    ['quarterly', ['2026-01-10', '2026-04-10', '2026-07-10'], '2026-10-10'],
    ['yearly', ['2024-02-29', '2025-02-28', '2026-02-28'], '2027-02-28'],
  ])('%s', (repeat, dates, nextDate) => {
    expect(findRepeats(same('Cedar Gym', 5000, ...dates))).toEqual([{ merchant: 'Cedar Gym', amount: 5000, repeat, nextDate }])
  })

  it.each([
    ['5 days', ['2026-01-01', '2026-01-06', '2026-01-11']],
    ['between weekly and biweekly', ['2026-01-01', '2026-01-11', '2026-01-21']],
    ['36 days', ['2026-01-01', '2026-02-06', '2026-03-14']],
    ['one gap that does not fit', ['2026-01-01', '2026-02-01', '2026-03-01', '2026-05-01']],
    ['mixed weekly and monthly', ['2026-01-01', '2026-01-08', '2026-02-08']],
    ['twice on one day', ['2026-01-01', '2026-01-01', '2026-02-01']],
  ])('not steady: %s', (_name, dates) => {
    expect(findRepeats(same('Cedar Gym', 5000, ...dates))).toEqual([])
  })

  it('separates two subscriptions at one merchant, whatever the case of its name', () => {
    const dates = ['2026-01-05', '2026-02-05', '2026-03-05']
    const txns = [...same('PIXELPINE', 999, ...dates), ...same('Pixelpine', 1999, '2026-01-20', '2026-02-20', '2026-03-20')]
    expect(findRepeats(txns).map((r) => [r.amount, r.nextDate])).toEqual([[999, '2026-04-05'], [1999, '2026-04-20']])
    expect(findRepeats([...same('PIXELPINE', 999, ...dates.slice(0, 2)), ...same('Pixelpine', 999, dates[2]!)])).toHaveLength(1)
  })

  it('counts history, and ignores money in, transfers and rows with no merchant', () => {
    const rows = same('Cedar Gym', 5000, '2026-01-15', '2026-02-15', '2026-03-15')
    expect(findRepeats(rows.map((t) => ({ ...t, counted: false })))).toHaveLength(1)
    expect(findRepeats(rows.map((t) => ({ ...t, amount: -t.amount })))).toEqual([])
    expect(findRepeats(rows.map((t) => ({ ...t, transferId: 'x' })))).toEqual([])
    expect(findRepeats(rows.map((t) => ({ ...t, merchant: '' })))).toEqual([])
  })

  it('leaves out a bill that should have come more than 10 days ago', () => {
    const rows = same('Cedar Gym', 5000, '2026-01-15', '2026-02-15', '2026-03-15')
    expect(findRepeatsAsOf(rows, '2026-04-25')).toMatchObject([{ nextDate: '2026-04-15' }])
    expect(findRepeatsAsOf(rows, '2026-04-26')).toEqual([])
  })
})
