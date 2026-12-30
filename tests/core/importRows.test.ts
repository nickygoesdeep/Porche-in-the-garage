import { describe, expect, it } from 'vitest'
import type { DraftTxn } from '../../core/src/csv.js'
import { fingerprinter } from '../../core/src/dedupe.js'
import { asRepeat, looksSwapped, sortRows, totalsOf } from '../../core/src/importRows.js'
import { account, ledger, transfer, txn, usd } from './build.js'

const file = (...rows: [date: string, dollars: number, description: string][]): DraftTxn[] => {
  const fingerprint = fingerprinter('checking')
  return rows.map(([date, dollars, description]) => ({
    date, amount: usd(dollars), description, merchant: description, fingerprint: fingerprint(date, usd(dollars), description),
  }))
}
const accounts = [account('checking', 'checking', 0), account('savings', 'savings', 0)]
const none = ledger({ accounts })
const sort = (rows: DraftTxn[], existing: DraftTxn[] = [], l = none) => sortRows(rows, new Set(existing.map((r) => r.fingerprint)), l, 'checking')

describe('sortRows', () => {
  const [one, two] = file(['2026-01-03', -4.75, 'Coffee'], ['2026-01-03', -4.75, 'Coffee'])

  it('tells new rows from ones already there, counting identical ones', () => {
    expect(sort([one!, two!])).toMatchObject({ fresh: [one, two], already: [] })
    expect(sort([one!, two!], [one!])).toMatchObject({ fresh: [two], already: [one] })
    expect(sort([one!, two!], [one!, two!])).toMatchObject({ fresh: [], already: [one, two] })
  })

  it('settles a tie by what was added by hand first, and then by the order of the file', () => {
    const [late, early] = [txn('checking', usd(-5), { id: 'late', date: '2026-01-12' }), txn('checking', usd(-5), { id: 'early', date: '2026-01-08' })]
    const rows = file(['2026-01-10', -5, 'A'], ['2026-01-06', -5, 'B'])
    // Were the 10th paired with the 8th, the 6th would look new.
    expect(sort(rows, [], ledger({ accounts, txns: [late, early] })).typed).toEqual([{ row: rows[0], txn: late }, { row: rows[1], txn: early }])
    const both = file(['2026-01-10', -5, 'A'], ['2026-01-06', -5, 'B'])
    expect(sort(both, [], ledger({ accounts, txns: [early] })).typed).toEqual([{ row: both[0], txn: early }])
  })

  it('points out rows that look like ones added by hand, one for one, nearest date first', () => {
    const mine = txn('checking', usd(-4.75), { id: 'typed', date: '2026-01-02' })
    const rows = file(['2026-01-05', -4.75, 'A'], ['2026-01-03', -4.75, 'B'], ['2026-01-03', -4.7, 'C'], ['2026-01-07', -4.75, 'D'])
    const sorted = sort(rows, [], ledger({ accounts, txns: [mine] }))
    expect(sorted.typed).toEqual([{ row: rows[1], txn: mine }])
    expect(sorted.fresh).toEqual([rows[0], rows[2], rows[3]])
  })

  it('takes a payment recorded by hand as one of them, but not imported rows, adjustments or other accounts', () => {
    const rows = file(['2026-01-03', -50, 'PAYMENT'])
    const typedWith = (...txns: ReturnType<typeof txn>[]) => sort(rows, [], ledger({ accounts, txns })).typed.length
    expect(typedWith(...transfer('checking', 'savings', usd(50)))).toBe(1)
    expect(typedWith(txn('checking', usd(-50), { importBatchId: 'b' }))).toBe(0)
    expect(typedWith(txn('checking', usd(-50), { adjustment: true }))).toBe(0)
    expect(typedWith(txn('savings', usd(-50)))).toBe(0)
  })
})

it('a real repeat gets a name of its own, so that it can be added beside the first', () => {
  const [coffee] = file(['2026-01-03', -4.75, 'Coffee'])
  const taken = new Set([coffee!.fingerprint])
  const second = asRepeat(coffee!, taken)
  expect(second).toMatchObject({ date: coffee!.date, amount: coffee!.amount })
  taken.add(second.fingerprint)
  const third = asRepeat(coffee!, taken)
  expect(new Set([coffee!.fingerprint, second.fingerprint, third.fingerprint]).size).toBe(3)
  // The same as the name it would have in a file that has both.
  expect(second.fingerprint).toBe(file(['2026-01-03', -4.75, 'Coffee'], ['2026-01-03', -4.75, 'Coffee'])[1]!.fingerprint)
})

it('totals say how much came in, how much went out and between which days', () => {
  expect(totalsOf([])).toBeNull()
  expect(totalsOf(file(['2026-01-09', -4, 'A'], ['2026-01-03', 10, 'B'], ['2026-02-01', -6, 'C']))).toEqual({
    count: 3, moneyIn: usd(10), moneyOut: usd(10), first: '2026-01-03', last: '2026-02-01',
  })
})

it('a card file with mostly money in looks swapped, and an everyday account’s never does', () => {
  const rows = file(['2026-01-03', 4, 'A'], ['2026-01-03', 5, 'B'], ['2026-01-04', -9, 'Payment'])
  expect([looksSwapped(rows, 'card'), looksSwapped(rows, 'checking'), looksSwapped(rows.slice(1), 'card')]).toEqual([true, false, false])
})
