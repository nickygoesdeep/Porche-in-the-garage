import { describe, expect, it } from 'vitest'
import type { Ledger, Txn } from '../../core/src/types.js'
import { filterRows, inNewestOrder, monthsOf, NO_FILTERS, NO_JOB, type Filters } from '../../core/src/activityList.js'
import { checkGroups, isPicked } from '../../web/src/lib/checkGroups.js'
import { effectWords } from '../../web/src/lib/effectWords.js'
import { emptyTxnFields, fieldsOfTxn, partsLeft, readTxnFields, type TxnFields } from '../../web/src/lib/txnFields.js'
import { txnWords } from '../../web/src/lib/txnWords.js'
import { account, job, jobTxn, ledger, transfer, txn, usd, withTxns } from '../core/build.js'

const TODAY = '2026-01-20'
const base = (over: Partial<Ledger> = {}): Ledger =>
  ledger({
    accounts: [account('checking', 'checking', usd(1000)), account('visa', 'card', usd(-500), usd(300)), account('loan', 'loan', usd(-900))],
    jobs: [job('dining', { name: 'Dining' }), job('rent', { name: 'Rent', kind: 'bill' }), job('old', { name: 'Old', archived: true })],
    ...over,
  })

describe('the list', () => {
  const cafe = jobTxn('checking', 'dining', usd(-12.5), { id: 'cafe', date: '2026-01-05', merchant: 'Corner Cafe', description: 'SQ *CORNER CAFE' })
  const none = txn('visa', usd(-40), { id: 'none', date: '2026-01-05', merchant: 'Books', createdAt: '2026-01-06T00:00:00Z' })
  const pay = txn('checking', usd(2000), { id: 'pay', date: '2025-12-31', merchant: 'Payroll', counted: false })
  const l = withTxns(base(), cafe, none, pay)
  const ids = (f: Partial<Filters>) => filterRows(l, inNewestOrder(l.txns), { ...NO_FILTERS, ...f }).map((t) => t.id)

  it('is newest first, and what was added last first within a day', () => {
    expect(ids({})).toEqual(['none', 'cafe', 'pay'])
    expect(monthsOf(l.txns)).toEqual(['2026-01', '2025-12'])
  })

  it('can be searched and filtered, all at once', () => {
    expect(ids({ search: ' corner ' })).toEqual(['cafe'])
    expect(ids({ search: 'sq *' })).toEqual(['cafe'])
    expect(ids({ search: '12.50' })).toEqual(['cafe'])
    expect(ids({ account: 'visa' })).toEqual(['none'])
    expect(ids({ job: 'dining' })).toEqual(['cafe'])
    expect(ids({ job: NO_JOB })).toEqual(['none', 'pay'])
    expect(ids({ month: '2025-12' })).toEqual(['pay'])
    expect(ids({ onlyNeedsJob: true })).toEqual(['none'])
    expect(ids({ onlyNeedsJob: true, account: 'checking' })).toEqual([])
  })
})

it('says in words what each row is', () => {
  const [out, back] = transfer('checking', 'visa', usd(50))
  const l = withTxns(base(), out!, back!)
  const words = (t: Parameters<typeof txnWords>[1]) => txnWords(l, t).map((w) => w.text)
  expect(words(out!)).toEqual(['Transfer to visa'])
  expect(words(back!)).toEqual(['Transfer from checking'])
  expect(words(txn('checking', -5))).toEqual(['Needs a job'])
  expect(words(txn('checking', -5, { splits: [{ jobId: 'dining', amount: -3 }, { jobId: null, amount: -2 }] }))).toEqual(['Part needs a job'])
  expect(words(jobTxn('checking', 'dining', -5))).toEqual(['Dining'])
  expect(words(jobTxn('checking', 'dining', -5, { confirmed: false }))).toEqual(['Dining', 'Not checked yet'])
  expect(words(txn('checking', -5, { splits: [{ jobId: 'dining', amount: -3 }, { jobId: 'rent', amount: -2 }] }))).toEqual(['Split: Dining, Rent'])
  expect(words(txn('checking', 5))).toEqual(['No job yet'])
  expect(words(txn('checking', -5, { adjustment: true }))).toEqual(['Balance adjustment'])
  expect(words(txn('checking', -5, { counted: false }))).toEqual(['History'])
  expect(words(txn('loan', -5))).toEqual(['Net worth only'])
})

it('marks what is still to look at as a note, never as a problem', () => {
  const l = base()
  const part = txn('checking', -5, { splits: [{ jobId: 'dining', amount: -3 }, { jobId: null, amount: -2 }] })
  expect(txnWords(l, txn('checking', -5))).toEqual([{ text: 'Needs a job', tone: 'note' }])
  expect(txnWords(l, part)).toEqual([{ text: 'Part needs a job', tone: 'note' }])
  expect(txnWords(l, jobTxn('checking', 'dining', -5, { confirmed: false }))).toEqual([
    { text: 'Dining', tone: 'plain' }, { text: 'Not checked yet', tone: 'soon' },
  ])
})

describe('readTxnFields', () => {
  const l = base()
  const fields = (over: Partial<TxnFields> = {}): TxnFields => ({
    ...emptyTxnFields('checking', TODAY), name: ' Cafe ', amount: '12.50', parts: [{ choice: 'dining', amount: '' }], ...over,
  })
  const read = (over: Partial<TxnFields> = {}) => readTxnFields(l, fields(over), TODAY)
  const value = (over: Partial<TxnFields> = {}) => (read(over) as { value: ReturnType<typeof Object> }).value
  const errors = (over: Partial<TxnFields> = {}) => (read(over) as { errors: object }).errors

  it('reads a purchase with one job', () => {
    expect(value()).toEqual({
      accountId: 'checking', date: TODAY, amount: usd(-12.5), description: 'Cafe', merchant: 'Cafe', confirmed: true, counted: true, debtPortion: 0,
      splits: [{ jobId: 'dining', amount: usd(-12.5) }],
    })
    expect(value({ parts: [{ choice: NO_JOB, amount: '' }] })).toMatchObject({ splits: [{ jobId: null, amount: usd(-12.5) }] })
  })

  it('needs a choice of job for a purchase, but not for money in', () => {
    expect(errors({ parts: [{ choice: '', amount: '' }] })).toEqual({ parts: ['Choose a job, or "No job yet".'] })
    expect(value({ direction: 'in', parts: [{ choice: NO_JOB, amount: '' }] })).toMatchObject({ amount: usd(12.5), splits: [{ jobId: null, amount: usd(12.5) }] })
  })

  it('refuses a split that does not add up, and says by how much', () => {
    const parts = (a: string, b: string) => [{ choice: 'dining', amount: a }, { choice: 'rent', amount: b }]
    expect(value({ parts: parts('10', '2.50') })).toMatchObject({ splits: [{ jobId: 'dining', amount: -1000 }, { jobId: 'rent', amount: -250 }] })
    expect(errors({ parts: parts('10', '2') })).toEqual({ total: '$0.50 still needs a place.' })
    expect(errors({ parts: parts('10', '3') })).toEqual({ total: "That's $0.50 more than the whole amount." })
    expect(errors({ parts: parts('10', '') })).toEqual({ partAmounts: [undefined, 'Type an amount.'] })
    expect(errors({ parts: parts('12.50', '0') })).toEqual({ partAmounts: [undefined, 'Type an amount above $0.'] })
    expect(partsLeft(l, fields({ parts: parts('10', '') }))).toBe(250)
  })

  it('refuses the same job twice, no name, no amount, and a date to come', () => {
    expect(errors({ parts: [{ choice: 'dining', amount: '10' }, { choice: 'dining', amount: '2.50' }] })).toEqual({ parts: [undefined, 'That job is already in the list.'] })
    expect(errors({ name: ' ', amount: '0', date: '2026-01-21' })).toEqual({
      name: 'Say who it was with.', amount: 'Type an amount above $0.', date: "That's in the future. Choose today or earlier.",
    })
    expect(errors({ date: '' })).toEqual({ date: 'Choose a date.' })
  })

  it('keeps the part of a refund that comes off a card’s old balance away from jobs', () => {
    const refund = { accountId: 'visa', direction: 'in' as const, amount: '260' }
    expect(value({ ...refund, parts: [{ choice: 'dining', amount: '' }] })).toMatchObject({
      debtPortion: usd(60), splits: [{ jobId: 'dining', amount: usd(200) }, { jobId: null, amount: usd(60) }],
    })
    expect(value({ ...refund, parts: [{ choice: NO_JOB, amount: '' }] })).toMatchObject({ debtPortion: usd(60), splits: [{ jobId: null, amount: usd(260) }] })
  })

  it('asks nothing about jobs when all of it comes off the old balance, however it was split before', () => {
    const old = { ...base(), accounts: [account('checking', 'checking', usd(1000)), account('visa', 'card', usd(-500), usd(500))] }
    const refund = { accountId: 'visa', direction: 'in' as const, amount: '50' }
    for (const parts of [[{ choice: 'dining', amount: '30' }, { choice: 'rent', amount: '20' }], [{ choice: '', amount: '' }]]) {
      expect(readTxnFields(old, fields({ ...refund, parts }), TODAY)).toMatchObject({ value: { debtPortion: usd(50), splits: [{ jobId: null, amount: usd(50) }] } })
    }
  })

  it('asks for another job when the one chosen has been deleted, but not for one that is only waiting', () => {
    const gone = fields({ parts: [{ choice: 'gone', amount: '' }] })
    expect(readTxnFields(l, gone, TODAY)).toEqual({ errors: { parts: ['Choose a job, or "No job yet".'] } })
    expect(readTxnFields(l, gone, TODAY, undefined, new Map([['gone', 'Tires']]))).toMatchObject({ value: { splits: [{ jobId: 'gone', amount: usd(-12.5) }] } })
    expect(errors({ parts: [{ choice: 'gone', amount: '10' }, { choice: 'dining', amount: '2.50' }] })).toEqual({ parts: ['Choose a job, or "No job yet".', undefined] })
    expect(value({ parts: [{ choice: 'old', amount: '' }] })).toMatchObject({ splits: [{ jobId: 'old', amount: usd(-12.5) }] })
  })

  it('refuses a date the database cannot hold', () => {
    expect(errors({ date: '1899-12-31' })).toEqual({ date: 'Choose a date after 1900.' })
  })

  it('gives no job to an account that has none, or to history', () => {
    const none = { parts: [{ choice: '', amount: '' }] }
    expect(value({ accountId: 'loan', ...none })).toMatchObject({ splits: [{ jobId: null, amount: usd(-12.5) }] })
    expect(value({ date: '2025-12-30', ...none })).toMatchObject({ counted: false, splits: [{ jobId: null, amount: usd(-12.5) }] })
    expect(value({ date: '2026-01-01', inStart: true, ...none })).toMatchObject({ counted: false })
    expect(value({ date: '2026-01-01' })).toMatchObject({ counted: true })
  })

  it('fills a form in with a row as it is, and reads back the same', () => {
    const rows = [
      jobTxn('checking', 'dining', usd(-12.5), { merchant: 'Cafe', description: 'SQ *CAFE' }),
      txn('checking', usd(-5), { merchant: 'Cafe', splits: [{ jobId: 'dining', amount: usd(-3) }, { jobId: null, amount: usd(-2) }] }),
      txn('visa', usd(260), { merchant: 'Shop', debtPortion: usd(60), splits: [{ jobId: 'dining', amount: usd(200) }, { jobId: null, amount: usd(60) }] }),
      txn('checking', usd(5), { merchant: 'Pay', date: '2026-01-01', counted: false }),
      jobTxn('checking', 'old', usd(-5), { merchant: 'Cafe', date: '2027-01-01' }),
    ]
    for (const t of rows) {
      const all = withTxns(l, t)
      const { value: same } = readTxnFields(all, fieldsOfTxn(all, t), TODAY, t) as { value: object }
      expect(same).toMatchObject({ date: t.date, amount: t.amount, merchant: t.merchant, counted: t.counted, debtPortion: t.debtPortion, splits: t.splits })
      expect(same).toMatchObject({ description: t.description })
    }
  })
})

describe('checkGroups', () => {
  const l = withTxns(
    base(),
    txn('checking', -500, { id: 'a', merchant: 'Cafe', confirmed: false, date: '2026-01-03' }),
    txn('checking', -700, { id: 'b', merchant: 'CAFE', confirmed: false, date: '2026-01-08' }),
    txn('checking', 300, { id: 'c', merchant: 'Cafe', confirmed: false }),
    jobTxn('checking', 'rent', -900, { id: 'd', merchant: 'Landlord', confirmed: false }),
    jobTxn('checking', 'rent', -900, { id: 'e', merchant: 'Landlord' }),
  )

  it('puts rows from one merchant together, purchases apart from money in, newest first', () => {
    const groups = checkGroups(l, new Set())
    expect(groups.map((g) => [g.merchant, g.rows.map((t) => t.id), g.total, g.jobId])).toEqual([
      ['CAFE', ['b', 'a'], -1200, undefined],
      ['Cafe', ['c'], 300, null],
      ['Landlord', ['d'], -900, 'rent'],
    ])
    expect(groups.map((g) => g.rows.filter((t) => isPicked(l, t)).length)).toEqual([0, 0, 1])
  })

  it('knows what the bank calls them, for rules, unless they came under several names', () => {
    const cafe = (id: string, importedAs: string | null) => txn('checking', -500, { id, merchant: 'Cafe', importedAs, confirmed: false })
    const name = (...rows: Txn[]) => checkGroups(withTxns(base(), ...rows), new Set())[0]!.bankName
    expect(name(cafe('a', 'Sq Corner 12'), cafe('b', 'SQ CORNER 12'))).toBe('Sq Corner 12')
    expect(name(cafe('a', null))).toBe('Cafe')
    expect(name(cafe('a', 'One'), cafe('b', 'Two'))).toBe(null)
  })

  it('leaves out rows that are asked about elsewhere', () => {
    expect(checkGroups(l, new Set(['a', 'b', 'c'])).map((g) => g.merchant)).toEqual(['Landlord'])
  })
})

it('effectWords say what a change does, before and after it', () => {
  const l = base()
  const e = {
    bills: [{ jobId: 'rent', from: '2026-02-05', to: '2026-01-05' }, { jobId: 'rent', from: '2026-02-05', to: null }, { jobId: 'rent', from: null, to: '2026-02-05' }],
    overspent: [{ jobId: 'dining', by: usd(8) }],
    archived: [{ jobId: 'dining', holds: usd(30) }],
  }
  expect(effectWords(l, e, TODAY, 'will').map((w) => w.text)).toEqual([
    'Dining will be overspent by $8.', 'Dining is archived, and will hold $30.', 'Rent will next be due Jan 5, 2026 instead of Feb 5.', 'Rent will count as paid.', 'Rent will be due again, on Feb 5.',
  ])
  expect(effectWords(l, e, TODAY, 'did').map((w) => w.text)).toEqual([
    'Dining is overspent by $8.', 'Dining is archived, and now holds $30.', 'Rent is now next due Jan 5, 2026. It was Feb 5.', 'Rent now counts as paid.', 'Rent is due again, on Feb 5.',
  ])
  const later = { overspent: [], archived: [], bills: [{ jobId: 'rent', from: '2026-06-01', to: '2027-06-01' }] }
  expect(effectWords(l, later, TODAY, 'will')[0]!.text).toBe('Rent will next be due Jun 1, 2027 instead of Jun 1.')
})
