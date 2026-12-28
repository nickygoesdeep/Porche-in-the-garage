import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { type CsvMap, parseCsv } from '../../core/src/csv.js'
import { findTransfers, tidyMerchant, withoutExisting } from '../../core/src/dedupe.js'
import { transfer, txn } from './build.js'

const MAP: CsvMap = { date: 'Date', description: 'Description', amount: 'Amount', dateFormat: 'MDY', flipSign: false }
const rowsOf = (accountId: string, ...lines: string[]) =>
  parseCsv(['Date,Description,Amount', ...lines].join('\n'), MAP, accountId).rows
const fingerprints = (rows: { fingerprint: string }[]) => new Set(rows.map((r) => r.fingerprint))

describe('tidyMerchant', () => {
  it('cuts long text on whole characters, so no half emoji is left', () => {
    for (const padding of [198, 199, 200]) {
      const name = tidyMerchant(`${'a'.repeat(padding)}\u{1F355}\u{1F355}\u{1F355}`)
      expect(name).not.toMatch(/\p{Surrogate}/u)
      expect([...name]).toHaveLength(200)
    }
  })

  it.each([
    ['SQ *TIDEPOOL COFFEE #112 HARBORVIEW OR', 'Tidepool Coffee'],
    ['TST* THE COPPER KETTLE', 'The Copper Kettle'],
    ['PAYPAL *PIXELPINE', 'Pixelpine'],
    ['PP*PIXELPINE', 'Pixelpine'],
    ['GREENLEAF GROCERY STORE 0417   LAKEMONT      WA', 'Greenleaf Grocery'],
    ['JUNIPER BAKERY   SAINT ALDER, CA  US', 'Juniper Bakery'],
    ['BRIGHTWAVE INTERNET 800-555-0142 WA', 'Brightwave Internet'],
    ['BRIGHTWAVE (800) 555-0142', 'Brightwave'],
    ['PIXELPINE MKTP*2K4LM91X0', 'Pixelpine Mktp'],
    ['CEDAR GYM DUES REF 99812', 'Cedar Gym Dues'],
    ["ROWAN'S   DELI", "Rowan's Deli"],
    ['7-TWELVE 34567', '7-Twelve'],
    ['STUDIO 54 SALON', 'Studio 54 Salon'],
    ['HARBOR MORTGAGE CO', 'Harbor Mortgage Co'],
    ['ACH DEBIT 99812 HARBOR LOAN CO', 'Ach Debit Harbor Loan Co'],
    ['Juniper Bakery', 'Juniper Bakery'],
    ['  #4471 ', '#4471'],
    ['800-555-0142', '800-555-0142'],
    ['', ''],
  ])('%s is %s', (description, merchant) => {
    expect(tidyMerchant(description)).toBe(merchant)
  })

  it.each([' ', ',', '#', '-', ' #', '#1 ', 'store ', '*a', 'a'])('is quick on a long run of "%s"', (piece) => {
    const description = `Oak${piece.repeat(200_000 / piece.length)}x`
    const start = performance.now()
    tidyMerchant(description)
    expect(performance.now() - start).toBeLessThan(500)
  })

  it('always leaves something to read', async () => {
    const piece = fc.constantFrom('SQ *', 'PP*', '#12', 'STORE', ' ', '  ', 'CA', '800-555-0142', '99812', '*', 'Oak')
    await fc.assert(
      fc.property(fc.oneof(fc.string(), fc.array(piece).map((p) => p.join(' '))), (description) => {
        expect(tidyMerchant(description) === '').toBe(description.trim() === '')
      }),
      { seed: 20261226, numRuns: 2000 },
    )
  })
})

describe('duplicates', () => {
  const coffee = '01/03/2026,SQ *TIDEPOOL COFFEE,-4.75'

  it('keeps two identical coffees apart, and adds nothing the second time', () => {
    const first = rowsOf('checking', coffee, coffee)
    expect(fingerprints(first).size).toBe(2)
    expect(withoutExisting(rowsOf('checking', coffee, coffee), fingerprints(first))).toEqual([])
  })

  it('adds only the new row when a later file overlaps', () => {
    const existing = fingerprints(rowsOf('checking', coffee))
    const later = rowsOf('checking', '01/04/2026,JUNIPER BAKERY,-6.00', coffee, coffee)
    expect(withoutExisting(later, existing).map((r) => r.merchant)).toEqual(['Juniper Bakery', 'Tidepool Coffee'])
  })

  it('adds each purchase once when two exports overlap and list a day in a different order', () => {
    const bakery = '06/20/2026,JUNIPER BAKERY,-6.00'
    const twin = '06/20/2026,SQ *TIDEPOOL COFFEE,-4.75'
    const june = rowsOf('checking', '06/01/2026,CEDAR GYM,-50.00', twin, bakery, twin, '06/30/2026,OAK SHOP,-9.00')
    const later = rowsOf('checking', '07/15/2026,OAK SHOP,-9.00', '06/30/2026,OAK SHOP,-9.00', bakery, twin, twin, twin)
    const added = withoutExisting(later, fingerprints(june))
    expect(added.map((r) => [r.date, r.amount])).toEqual([['2026-07-15', -900], ['2026-06-20', -475]])
  })

  it('ignores spacing and case, but not account, date, amount or reference', () => {
    const [base] = rowsOf('checking', '01/03/2026,Oak Shop 1111,-4.75')
    const same = (accountId: string, line: string) => rowsOf(accountId, line)[0]!.fingerprint === base!.fingerprint
    expect(same('checking', '1/3/26, OAK   SHOP 1111 ,-$4.75')).toBe(true)
    expect(same('savings', '01/03/2026,Oak Shop 1111,-4.75')).toBe(false)
    expect(same('checking', '01/04/2026,Oak Shop 1111,-4.75')).toBe(false)
    expect(same('checking', '01/03/2026,Oak Shop 1111,4.75')).toBe(false)
    expect(same('checking', '01/03/2026,Oak Shop 2222,-4.75')).toBe(false)
  })
})

describe('findTransfers', () => {
  const out = (id: string, accountId: string, date: string, amount = -20000) => txn(accountId, amount, { id, date })
  const into = (id: string, accountId: string, date: string) => out(id, accountId, date, 20000)

  it.each([
    ['2026-01-06', '2026-01-06', true],
    ['2026-01-06', '2026-01-10', true],
    ['2026-01-10', '2026-01-06', true],
    ['2026-01-06', '2026-01-11', false],
  ])('out %s, in %s: %s', (from, to, found) => {
    const pairs = findTransfers([into('in', 'savings', to), out('out', 'checking', from)])
    expect(pairs).toEqual(found ? [{ a: 'out', b: 'in' }] : [])
  })

  it('needs opposite amounts in two accounts, history included, not already a transfer', () => {
    const o = out('out', 'checking', '2026-01-06')
    const i = into('in', 'savings', '2026-01-06')
    expect(findTransfers([o, { ...i, amount: 20001 }])).toEqual([])
    expect(findTransfers([o, { ...i, amount: -20000 }])).toEqual([])
    expect(findTransfers([o, { ...i, accountId: 'checking' }])).toEqual([])
    expect(findTransfers([o, { ...i, counted: false }])).toHaveLength(1)
    expect(findTransfers([{ ...o, amount: 0 }, { ...i, amount: 0 }])).toEqual([])
    expect(findTransfers(transfer('checking', 'savings', 20000))).toEqual([])
  })

  it('pairs the closest dates first, each row once, in any order', () => {
    const rows = [
      out('o1', 'checking', '2026-01-05'),
      out('o2', 'checking', '2026-01-08'),
      out('o3', 'checking', '2026-01-08'),
      into('i1', 'savings', '2026-01-08'),
      into('i2', 'savings', '2026-01-09'),
    ]
    const expected = [{ a: 'o2', b: 'i1' }, { a: 'o3', b: 'i2' }]
    expect(findTransfers(rows)).toEqual(expected)
    expect(findTransfers(rows.toReversed())).toEqual(expected)
  })
})
