import { readFileSync } from 'node:fs'
import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { type CsvMap, guessDateFormat, guessMap, parseAmount, parseCsv, readHeaders } from '../../core/src/csv.js'
import { withoutExisting } from '../../core/src/dedupe.js'

const fixture = (name: string) => readFileSync(new URL(`../fixtures/${name}.csv`, import.meta.url), 'utf8')

const SIGNED: CsvMap = { date: 'Date', description: 'Description', amount: 'Amount', dateFormat: 'MDY', flipSign: false }
const COLUMNS: CsvMap = { date: 'Date', description: 'Description', debit: 'Debit', credit: 'Credit', dateFormat: 'MDY', flipSign: false }

const signed = (lines: string[], over: Partial<CsvMap> = {}) =>
  parseCsv(['Date,Description,Amount', ...lines].join('\n'), { ...SIGNED, ...over }, 'checking')
const columns = (...lines: string[]) => parseCsv(['Date,Description,Debit,Credit', ...lines].join('\n'), COLUMNS, 'checking')
const summary = ({ rows }: ReturnType<typeof parseCsv>) => rows.map((r) => [r.date, r.amount, r.merchant])

describe('parseAmount', () => {
  it.each([
    ['$1,204.00', 120400],
    ['45', 4500],
    ['45.1', 4510],
    ['.50', 50],
    ['0.00', 0],
    ['+45.10', 4510],
    [' 45.10 ', 4510],
    ['-$45.10', -4510],
    ['$-45.10', -4510],
    ['\u221245.10', -4510],
    ['(45.10)', -4510],
    ['($1,045.10)', -104510],
    ['45.10-', -4510],
    ['45.10 CR', 4510],
    ['45.10DR', -4510],
    ['1,234,567.89', 123456789],
    ['90071992547409.91', Number.MAX_SAFE_INTEGER],
  ])('reads %s', (raw, cents) => {
    expect(parseAmount(raw)).toBe(cents)
  })

  it.each([
    '', ' ', '-', '$', '.', '()', '1.005', 'abc', '1,20', '1.234,56', '12,34,567', '1234,567', '0,123', ',123', '45.',
    '1 204', '--45', '-$-45', '-45-', '(-45)', '(45', '45)', '-45 CR', '45- DR', '1e3', '0x10', '45 USD', 'NaN',
    '90071992547409.92', '99999999999999999999',
  ])('refuses "%s"', (raw) => {
    expect(parseAmount(raw)).toBeNull()
  })

  it('never answers minus zero', () => {
    expect(parseAmount('-0.00')).toBe(0)
  })
})

describe('guessMap', () => {
  it.each([
    [['Date', 'Description', 'Amount', 'Balance'], { date: 'Date', description: 'Description', amount: 'Amount' }],
    [['Posting Date', 'Transaction Date', 'Name', 'Withdrawals', 'Deposits'], { date: 'Transaction Date', description: 'Name', debit: 'Withdrawals', credit: 'Deposits' }],
    [['Posted Date', 'Memo', 'Payee', 'AMOUNT'], { date: 'Posted Date', description: 'Payee', amount: 'AMOUNT' }],
    [[' date ', 'Merchant', 'Debit', 'Credit'], { date: ' date ', description: 'Merchant', debit: 'Debit', credit: 'Credit' }],
    [['Date', 'Memo', 'Credit Card', 'Credit Limit', 'Debit Card No.', 'Running Bal.', 'Balance Amount'], { date: 'Date', description: 'Memo' }],
    [['Date', 'Description', 'Amount', 'Debit', 'Credit'], { date: 'Date', description: 'Description', debit: 'Debit', credit: 'Credit' }],
    [[], {}],
  ])('%j', (headers, expected) => {
    expect(guessMap(headers)).toEqual(expected)
  })
})

describe('guessDateFormat', () => {
  it.each([
    [['01/02/2026', '03/04/2026'], 'MDY'],
    [['01/02/2026', '01/13/2026'], 'MDY'],
    [['01/02/2026', '13/01/2026'], 'DMY'],
    [['2026-01-02'], 'YMD'],
    [['', 'n/a', '2026/1/2 08:15'], 'YMD'],
    [[], 'MDY'],
  ])('%j is %s', (samples, format) => {
    expect(guessDateFormat(samples)).toBe(format)
  })
})

describe('readHeaders', () => {
  it('skips summary lines above the header', () => {
    expect(readHeaders(fixture('summary-above'))).toEqual(['Date', 'Description', 'Amount', 'Running Bal.'])
  })

  it('reads commas, semicolons and tabs', () => {
    expect(readHeaders(fixture('signed-amount'))).toEqual(['Date', 'Description', 'Amount', 'Balance'])
    expect(readHeaders(fixture('semicolon-bom'))).toEqual(['Posted Date', 'Payee', 'Memo', 'Amount'])
    expect(readHeaders(fixture('tab-withdrawals'))).toEqual(['Date', 'Merchant', 'Withdrawals', 'Deposits'])
  })

  it('falls back to the first row that is not empty', () => {
    expect(readHeaders('\n;;\nWhen;What;How much\n1;2;3')).toEqual(['When', 'What', 'How much'])
    expect(readHeaders('')).toEqual([])
  })
})

describe('parseCsv: bank files', () => {
  const read = (name: string, dateFormat: CsvMap['dateFormat'], flipSign = false) => {
    const text = fixture(name)
    return parseCsv(text, { ...(guessMap(readHeaders(text)) as CsvMap), dateFormat, flipSign }, 'a')
  }

  it('a signed amount, with quoted commas and two identical coffees', () => {
    const result = read('signed-amount', 'MDY')
    expect(result.errors).toEqual([])
    expect(summary(result)).toEqual([
      ['2026-01-02', 215000, 'Payroll Maple Street Studio'],
      ['2026-01-03', -475, 'Tidepool Coffee'],
      ['2026-01-03', -475, 'Tidepool Coffee'],
      ['2026-01-05', -6218, 'Fern, Oak & Co'],
      ['2026-01-06', -20000, 'Transfer To Savings'],
    ])
    expect(new Set(result.rows.map((r) => r.fingerprint)).size).toBe(5)
  })

  it('separate debit and credit columns', () => {
    const result = read('debit-credit', 'MDY')
    expect(result.errors).toEqual([])
    expect(summary(result)).toEqual([
      ['2026-01-02', -8412, 'Greenleaf Grocery'],
      ['2026-01-04', -5999, 'Brightwave Internet'],
      ['2026-01-07', 12550, 'Mobile Deposit'],
      ['2026-01-09', 1240, 'Return Greenleaf Grocery'],
    ])
  })

  it('a card export where purchases are positive', () => {
    const result = read('card-positive', 'YMD', true)
    expect(result.errors).toEqual([])
    expect(summary(result)).toEqual([
      ['2026-01-04', -3860, 'The Copper Kettle'],
      ['2026-01-06', -120400, 'Pixelpine'],
      ['2026-01-08', 35000, 'Payment Thank You'],
      ['2026-01-09', 1525, 'Greenleaf Grocery Refund'],
    ])
  })

  it('summary lines above the header', () => {
    const result = read('summary-above', 'MDY')
    expect(result.errors).toEqual([{ line: 8, reason: 'amount is missing' }])
    expect(summary(result)).toEqual([
      ['2026-01-12', -1750, 'Paper Lantern Books'],
      ['2026-01-15', 50000, 'Payment From Rowan Pell'],
      ['2026-01-20', -7500, 'Cedar Gym Monthly Dues'],
    ])
  })

  it('semicolons, a BOM, CRLF and a line break inside quotes', () => {
    const result = read('semicolon-bom', 'DMY')
    expect(result.errors).toEqual([])
    expect(summary(result)).toEqual([
      ['2026-01-13', -131000, 'Marrow, Pine & Sons'],
      ['2026-01-14', -620, 'Juniper Bakery'],
      ['2026-01-15', -980, 'Juniper "JB" Bakery'],
      ['2026-01-31', 42, 'Interest'],
    ])
  })

  it('tabs, times and withdrawal and deposit columns', () => {
    const result = read('tab-withdrawals', 'YMD')
    expect(result.errors).toEqual([])
    expect(summary(result)).toEqual([
      ['2026-01-02', -4500, 'Nimbus Mobile'],
      ['2026-01-03', 98000, 'Riverbend Payroll'],
    ])
  })
})

describe('parseCsv: rows it cannot read', () => {
  it('reports a bad date by line and keeps the other rows', () => {
    const { rows, errors } = signed(['01/02/2026,Shop,-1.00', '02/30/2026,Shop,-2.00', '01/04/2026,Shop,-3.00'])
    expect(rows.map((r) => r.amount)).toEqual([-100, -300])
    expect(errors).toEqual([{ line: 3, reason: "date can't be read" }])
  })

  it('counts blank lines and line breaks inside quotes', () => {
    const { rows, errors } = signed(['', '01/02/2026,"Two\nlines",-1.00', ' , ,', 'bad,Shop,-2.00'])
    expect(rows.map((r) => r.description)).toEqual(['Two lines'])
    expect(errors.map((e) => e.line)).toEqual([6])
  })

  it('treats old Mac and mixed line endings as line breaks', () => {
    const text = 'Date,Description,Amount\r\n01/02/2026,A,-1.00\n01/03/2026,B,-2.00\r01/04/2026,C,nope\r\n'
    const { rows, errors } = parseCsv(text, SIGNED, 'checking')
    expect(rows).toHaveLength(2)
    expect(errors.map((e) => e.line)).toEqual([4])
  })

  it.each([
    ['1/2/2026', 'MDY', '2026-01-02'],
    ['01-02-26', 'MDY', '2026-01-02'],
    ['2.1.2026', 'DMY', '2026-01-02'],
    ['2026/1/2', 'YMD', '2026-01-02'],
    ['26-01-02', 'YMD', '2026-01-02'],
    ['02/29/2028', 'MDY', '2028-02-29'],
    ['01/02/2026 11:45 PM', 'MDY', '2026-01-02'],
    ['2026-01-02T23:45:10.123Z', 'YMD', '2026-01-02'],
    ['02/29/2026', 'MDY', null],
    ['13/01/2026', 'MDY', null],
    ['00/10/2026', 'MDY', null],
    ['01/02-2026', 'MDY', null],
    ['01/02/026', 'MDY', null],
    ['2026-01-02', 'MDY', null],
    ['01/02/2026 and more', 'MDY', null],
  ] as const)('date %s as %s is %s', (raw, dateFormat, expected) => {
    const { rows, errors } = signed([`${raw},Shop,-1.00`], { dateFormat })
    expect(rows.map((r) => r.date)).toEqual(expected ? [expected] : [])
    expect(errors).toHaveLength(expected ? 0 : 1)
  })

  it('names what is wrong with an amount', () => {
    const { rows, errors } = signed(['01/02/2026,Shop,', '01/02/2026,Shop,0.00', '01/02/2026,Shop,"1,20"', '01/02/2026,Shop'])
    expect(rows).toEqual([])
    expect(errors.map((e) => e.reason)).toEqual(['amount is missing', 'amount is zero', "amount can't be read", 'amount is missing'])
  })

  it('takes direction from the debit and credit columns, not the sign', () => {
    const { rows, errors } = columns(
      '01/02/2026,Shop,5.00,', '01/02/2026,Shop,-5.00,0.00', '01/02/2026,Shop,,-7.00', '01/02/2026,Shop,0.00,$7.00', '01/02/2026,Shop,5.00',
    )
    expect(errors).toEqual([])
    expect(rows.map((r) => r.amount)).toEqual([-500, -500, 700, 700, -500])
  })

  it('refuses both columns filled, neither, or one unreadable', () => {
    const { rows, errors } = columns('01/02/2026,Shop,5.00,5.00', '01/02/2026,Shop,,', '01/02/2026,Shop,0.00,0.00', '01/02/2026,Shop,5.00,n/a')
    expect(rows).toEqual([])
    expect(errors.map((e) => e.reason)).toEqual([
      'debit and credit are both filled', 'amount is missing', 'amount is missing', "amount can't be read",
    ])
  })

  it('flips a single amount column only', () => {
    expect(signed(['01/02/2026,Shop,5.00'], { flipSign: true }).rows[0]!.amount).toBe(-500)
    const text = 'Date,Description,Debit,Credit\n01/02/2026,Shop,5.00,'
    expect(parseCsv(text, { ...COLUMNS, flipSign: true }, 'checking').rows[0]!.amount).toBe(-500)
  })

  it('refuses a row with more cells than the header, where an unquoted comma has shifted the amount', () => {
    const { rows, errors } = signed(['01/02/2026,Shop,-1,204.00', '01/03/2026,Shop,-2.00,,'])
    expect(rows.map((r) => r.amount)).toEqual([-200])
    expect(errors).toEqual([{ line: 2, reason: 'more cells than the header' }])
  })

  it('loses only the bad row to a stray quote', () => {
    const lines = ['01/02/2026,"Shop,-1.00', '01/03/2026,Shop,-2.00', '01/04/2026,"Bob" Shop,-3.00', '01/05/2026,Shop,-4.00']
    const { rows, errors } = signed(lines)
    expect(rows.map((r) => r.amount)).toEqual([-200, -400])
    expect(errors).toEqual([2, 4].map((line) => ({ line, reason: "quotes don't match" })))
  })

  it('does not merge rows when two stray quotes pair up', () => {
    const { rows, errors } = signed(['01/02/2026,"Shop,-1.00', '01/03/2026,Shop,-2.00', '01/04/2026,Bob",-3.00'])
    expect(rows.map((r) => r.amount)).toEqual([-200, -300])
    expect(errors.map((e) => e.line)).toEqual([2])
  })

  it('keeps a row whose description is blank', () => {
    expect(signed(['01/02/2026,,-1.00']).rows).toMatchObject([{ amount: -100, description: '', merchant: '' }])
  })

  it('finds columns whatever their case and padding', () => {
    const { rows } = parseCsv('DATE , Description,amount\n01/02/2026,Shop,-1.00', SIGNED, 'checking')
    expect(rows).toHaveLength(1)
  })

  it.each([
    ['a column is not in the file', 'Date,Description,Total\n01/02/2026,Shop,-1.00', SIGNED],
    ['the file is empty', '', SIGNED],
    ['no amount column is chosen', 'Date,Description\n01/02/2026,Shop', { ...SIGNED, amount: undefined }],
    ['amount and debit are both chosen', 'Date,Description,Amount,Debit\n01/02/2026,Shop,1,1', { ...SIGNED, debit: 'Debit' }],
  ])('one error on line 1 when %s', (_name, text, map) => {
    expect(parseCsv(text, map as CsvMap, 'checking')).toEqual({ rows: [], errors: [{ line: 1, reason: expect.any(String) }] })
  })

  it('reports the first transaction of a file with no header instead of losing it', () => {
    const text = '01/02/2026,Shop,-1.00\n01/03/2026,Shop,-2.00'
    const map = { ...SIGNED, date: '01/02/2026', description: 'Shop', amount: '-1.00' }
    const { rows, errors } = parseCsv(text, map, 'checking')
    expect(rows.map((r) => r.amount)).toEqual([-200])
    expect(errors).toEqual([{ line: 1, reason: 'used as the column names, but looks like a transaction' }])
  })
})

describe('parseCsv: any file', () => {
  const RUNS = { seed: 20261226, numRuns: 1000 }
  const two = (n: number) => String(n).padStart(2, '0')

  const good = fc.record({
    kind: fc.constant('good' as const),
    day: fc.integer({ min: 1, max: 3 }),
    cents: fc.constantFrom(-475, 475, -120400, 1, -99999999),
    text: fc.oneof(
      fc.constantFrom('SQ *TIDEPOOL #112', 'SQ *TIDEPOOL #113', 'Fern, Oak; Co', 'Two\nlines', 'A "quoted" name', ''),
      fc.string({ maxLength: 12 }),
    ),
  })
  const bad = fc.constantFrom('99/99/2026,Shop,-1.00', '01/02/2026,Shop,x', '01/02/2026,"Shop,-1.00', 'Total', '01/02/2026,Shop,0,,9')
  const line = fc.oneof(
    { weight: 6, arbitrary: good },
    { weight: 2, arbitrary: bad.map((text) => ({ kind: 'bad' as const, text })) },
    { weight: 1, arbitrary: fc.constantFrom('', ' ', ',,').map((text) => ({ kind: 'blank' as const, text })) },
  )

  /** Commas only: the bad lines above are written that way. */
  const write = (l: typeof line extends fc.Arbitrary<infer T> ? T : never) =>
    l.kind === 'good'
      ? `01/${two(l.day)}/2026,"${l.text.replaceAll('"', '""')}",${(l.cents / 100).toFixed(2)}`
      : l.text

  it('accounts for every row, and importing it again adds nothing', () => {
    fc.assert(
      fc.property(fc.array(line, { maxLength: 25 }), fc.constantFrom('\n', '\r\n'), (lines, eol) => {
        const text = ['Date,Description,Amount', ...lines.map(write)].join('\n').replace(/\r\n?|\n/g, eol)
        const { rows, errors } = parseCsv(text, SIGNED, 'checking')

        expect(rows.map((r) => r.amount)).toEqual(lines.flatMap((l) => (l.kind === 'good' ? [l.cents] : [])))
        expect(errors).toHaveLength(lines.filter((l) => l.kind === 'bad').length)

        const seen = new Set(rows.map((r) => r.fingerprint))
        expect(seen.size).toBe(rows.length)
        expect(withoutExisting(parseCsv(text, SIGNED, 'checking').rows, seen)).toEqual([])
      }),
      RUNS,
    )
  })

  it('never throws, and never quotes the file in a reason', () => {
    fc.assert(
      fc.property(fc.string({ unit: fc.constantFrom('"', ',', '\n', '\r', '7', '/', '.', 'z'), maxLength: 60 }), (body) => {
        const { errors } = parseCsv(`Date,Description,Amount\n${body}`, SIGNED, 'checking')
        const reasons = ["date can't be read", "amount can't be read", 'amount is missing', 'more cells than the header', "quotes don't match"]
        for (const { reason } of errors) expect(reasons).toContain(reason)
      }),
      RUNS,
    )
  })
})
