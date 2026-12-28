import { readFileSync } from 'node:fs'
import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { type CsvMap, guessDateFormat, guessFromFile, guessMap, lineAt, parseCsv, readHeaders } from '../../core/src/csv.js'
import { parseAmount } from '../../core/src/amounts.js'
import { withoutExisting } from '../../core/src/dedupe.js'

const fixture = (name: string) => readFileSync(new URL(`../fixtures/${name}.csv`, import.meta.url), 'utf8')

const SIGNED: CsvMap = { date: 'Date', description: 'Description', amount: 'Amount', dateFormat: 'MDY', flipSign: false }
const TYPED: CsvMap = { ...SIGNED, type: 'Type' }
const NO_AMOUNT = 'no amount, so nothing to import'
const COLUMNS: CsvMap = { date: 'Date', description: 'Description', debit: 'Debit', credit: 'Credit', dateFormat: 'MDY', flipSign: false }

const signed = (lines: string[], over: Partial<CsvMap> = {}) =>
  parseCsv(['Date,Description,Amount', ...lines].join('\n'), { ...SIGNED, ...over }, 'checking')
const typed = (lines: string[], over: Partial<CsvMap> = {}) =>
  parseCsv(['Date,Description,Amount,Type', ...lines].join('\n'), { ...TYPED, ...over }, 'checking')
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

describe('guessFromFile', () => {
  const file = (header: string, ...lines: string[]) => guessFromFile([header, ...lines].join('\n'))
  const typeOf = (...rows: [type: string, amount: string][]) =>
    file('Date,Description,Type,Amount', ...rows.map(([type, amount]) => `01/02/2026,Shop,${type},${amount}`)).type

  it.each([
    ['type-column', { date: 'Date', description: 'Description', amount: 'Amount', type: 'Transaction Type', dateFormat: 'MDY' }],
    ['summary-above', { date: 'Date', description: 'Description', amount: 'Amount', dateFormat: 'MDY' }],
    ['semicolon-bom', { date: 'Posted Date', description: 'Payee', amount: 'Amount', dateFormat: 'DMY' }],
    ['tab-withdrawals', { date: 'Date', description: 'Merchant', debit: 'Withdrawals', credit: 'Deposits', dateFormat: 'YMD' }],
    ['card-positive', { date: 'Transaction Date', description: 'Description', amount: 'Amount', dateFormat: 'YMD' }],
  ])('%s', (name, expected) => {
    expect(guessFromFile(fixture(name))).toEqual(expected)
  })

  it('picks a type column when at least half its values say debit or credit', () => {
    expect(typeOf(['DR', '1.00'], ['', '2.00'], [' credit ', '3.00'])).toBe('Type')
    expect(typeOf(['Debit', '20.00'], ['Fee', '5.00'])).toBe('Type')
    expect(typeOf(['Debit', '20.00'], ['Fee', '5.00'], ['ACH', '5.00'])).toBeUndefined()
    expect(typeOf(['Sale', '1.00'])).toBeUndefined()
    expect(typeOf(['', '1.00'])).toBeUndefined()
  })

  it('leaves the type out only when every sign already agrees with it', () => {
    expect(typeOf(['Debit', '-1.00'], ['Credit', '2.00'])).toBeUndefined()
    expect(typeOf(['Debit', '(1.00)'], ['Credit', '2.00'], ['Fee', '-3.00'], ['Debit', ''])).toBeUndefined()
    expect(typeOf(['Debit', '20.00'], ['Credit', '900.00'], ['Debit', '-20.00'])).toBe('Type')
    expect(typeOf(['Debit', '-1.00'], ['Credit', '-2.00'])).toBe('Type')
  })

  it('never picks a type from a mapped column, or beside debit and credit columns', () => {
    expect(file('Date,Description,Amount', '01/02/2026,Deposit,1.00').type).toBeUndefined()
    expect(file('Date,Description,Debit,Credit,Type', '01/02/2026,Shop,1.00,,Debit').type).toBeUndefined()
  })

  it('looks at every row for the type', () => {
    const debits = Array.from({ length: 60 }, (): [string, string] => ['Debit', '-1.00'])
    expect(typeOf(...debits)).toBeUndefined()
    expect(typeOf(...debits, ['Credit', '-1.00'])).toBe('Type')
  })

  it('looks at every date, and leaves the format out when no single one fits', () => {
    const formatOf = (...dates: string[]) => file('Date,Description,Amount', ...dates.map((d) => `"${d}",Shop,-1.00`))
    const times = (n: number, date: string) => Array.from({ length: n }, () => date)
    expect(formatOf(...times(30, '09/02/2026'), ...times(30, '03/02/2026'), ...times(30, '28/01/2026')).dateFormat).toBe('DMY')
    expect(formatOf('01/02/2026', 'Total').dateFormat).toBe('MDY')
    expect(formatOf('01/13/2026', '13/01/2026')).not.toHaveProperty('dateFormat')
    expect(formatOf('01/02/2026', '2026-01-03')).not.toHaveProperty('dateFormat')
    expect(formatOf('Jan 2, 2026')).not.toHaveProperty('dateFormat')
  })

  it('leaves out what it cannot find', () => {
    expect(guessFromFile('')).toEqual({})
    expect(file('When,What', '1,2')).toEqual({})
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

  it('prefers a header near the top, but finds one further down', () => {
    const rows = Array.from({ length: 60 }, () => '01/02/2026;-1.00')
    expect(readHeaders(['Date;Amount', ...rows, 'Date,Description,Amount,Memo'].join('\n'))).toEqual(['Date', 'Amount'])
    expect(readHeaders([...rows.map(() => 'About this file'), 'Date,Amount'].join('\n'))).toEqual(['Date', 'Amount'])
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

  it('an unsigned amount with a debit or credit column', () => {
    const text = fixture('type-column')
    const result = parseCsv(text, { ...(guessFromFile(text) as CsvMap), flipSign: false }, 'a')
    expect(result.errors).toEqual([])
    expect(summary(result)).toEqual([
      ['2026-01-02', -4500, 'Nimbus Mobile'],
      ['2026-01-05', 198000, 'Riverbend Payroll'],
      ['2026-01-14', -620, 'Juniper Bakery'],
      ['2026-01-16', 620, 'Juniper Bakery Refund'],
    ])
  })

  it('summary lines above the header', () => {
    const result = read('summary-above', 'MDY')
    expect(result.errors).toEqual([{ line: 8, reason: NO_AMOUNT }])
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
    expect(errors.map((e) => e.reason)).toEqual([NO_AMOUNT, 'amount is zero', "amount can't be read", NO_AMOUNT])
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
      'debit and credit are both filled', NO_AMOUNT, NO_AMOUNT, "amount can't be read",
    ])
  })

  it('flips a single amount column only', () => {
    expect(signed(['01/02/2026,Shop,5.00'], { flipSign: true }).rows[0]!.amount).toBe(-500)
    const text = 'Date,Description,Debit,Credit\n01/02/2026,Shop,5.00,'
    expect(parseCsv(text, { ...COLUMNS, flipSign: true }, 'checking').rows[0]!.amount).toBe(-500)
  })

  it('never flips an amount the bank marked CR or DR', () => {
    const { rows, errors } = signed(['01/02/2026,Shop,20.00', '01/03/2026,Payment,50.00 CR', '01/04/2026,Shop,5.00DR'], { flipSign: true })
    expect(errors).toEqual([])
    expect(rows.map((r) => r.amount)).toEqual([-2000, 5000, -500])
  })

  it('refuses a row with more cells than the header', () => {
    const { rows, errors } = signed(['01/02/2026,Shop, Inc,-1.00', '01/03/2026,Shop,-2.00,,', '01/04/2026,Shop,-3.00,oops'])
    expect(rows.map((r) => r.amount)).toEqual([-200])
    expect(errors).toEqual([2, 4].map((line) => ({ line, reason: 'more cells than the header' })))
  })

  it.each([
    ['past the last column', 'Date,Description,Amount', '01/02/2026,Shop,-1,204.00'],
    ['under a spare column at the end', 'Date,Description,Amount,', '01/02/2026,Shop,$1,204'],
    ['under a spare column in the middle', 'Date,Amount,,Description', '01/02/2026,-$12,204.00,Shop'],
    ['from a credit column', 'Date,Description,Debit,Credit,', '01/02/2026,Shop,,1,204.00'],
    ['beside a note', 'Date,Description,Amount,Note', '01/02/2026,Shop,-1,204.00'],
    ['with a trailing minus', 'Date,Amount,,Description', '01/02/2026,1,204.00-,Shop'],
    ['with a trailing DR', 'Date,Amount,,Description', '01/02/2026,1,204.00 DR,Shop'],
    ['in a row longer than the header', 'Date,Description,Amount,Balance', '01/02/2026,Shop,-1,204.00,955.00'],
    ['over a million', 'Date,Description,Amount', '01/02/2026,Shop,1,204,500.00'],
  ])('reports an amount split by its own comma: %s', (_name, head, row) => {
    const map = head.includes('Debit') ? COLUMNS : SIGNED
    expect(parseCsv(`${head}\n${row}`, map, 'checking')).toEqual({
      rows: [],
      errors: [{ line: 2, reason: 'amount may be split by a comma' }],
    })
  })

  it('reports a split beside a blank balance when the other amounts have cents', () => {
    const file = (...lines: string[]) => parseCsv(['Date,Description,Amount,Balance', ...lines].join('\n'), SIGNED, 'checking')
    const split = '01/02/2026,Shop,-1,204.00'
    const reason = 'amount may be split by a comma'
    expect(file(split, '01/03/2026,Shop,-5.25,')).toMatchObject({ rows: [{ amount: -525 }], errors: [{ line: 2, reason }] })
    expect(file(split, split, '01/03/2026,Shop,-5.25,').errors).toEqual([2, 3].map((line) => ({ line, reason })))
    expect(file(split, '01/03/2026,Shop,-5.25,', '01/04/2026,Shop,-45,').errors).toEqual([])
    expect(file('01/02/2026,Shop,-20,204.00', '01/03/2026,Shop,-45,159.00').errors).toEqual([])
  })

  it.each([
    ['a named column after it', 'Date,Description,Amount,Balance', '01/02/2026,Shop,-20,204.00', -2000],
    ['a running balance after it', 'Date,Description,Amount,Running Bal.', '01/02/2026,Shop,-20,204.00', -2000],
    ['a check number after it', 'Date,Description,Amount,Check Number', '01/02/2026,Shop,-20,204', -2000],
    ['a blank spare column', 'Date,Description,Amount,', '01/02/2026,Shop,-20,', -2000],
    ['cents of its own', 'Date,Amount,,Description', '01/02/2026,-20.00,204,Shop', -2000],
    ['something else in the spare column', 'Date,Amount,,Description', '01/02/2026,-20,1204,Shop', -2000],
  ])('still reads a whole-dollar amount with %s', (_name, head, row, amount) => {
    const { rows, errors } = parseCsv(`${head}\n${row}`, SIGNED, 'checking')
    expect(errors).toEqual([])
    expect(rows.map((r) => r.amount)).toEqual([amount])
  })

  it('takes direction from the type column, not flipSign', () => {
    const out = ['Debit', ' DR ', 'd', 'WITHDRAWAL'].map((t) => `01/02/2026,Shop,5.00,${t}`)
    const into = ['Credit', 'cr', 'C', 'deposit'].map((t) => `01/02/2026,Shop,5.00,${t}`)
    for (const flipSign of [false, true]) {
      const { rows, errors } = typed([...out, ...into], { flipSign })
      expect(errors).toEqual([])
      expect(rows.map((r) => r.amount)).toEqual([...Array(4).fill(-500), ...Array(4).fill(500)])
    }
  })

  it.each([
    ['debits are positive', ['20.00,Debit', '900.00,Credit', '-20.00,Debit'], [-2000, 90000], [4]],
    ['a tie counts as positive', ['-20.00,Debit', '20.00,Debit'], [-2000], [2]],
    ['debits are negative', ['-20.00,Debit', '-30.00,Debit', '900.00,Credit', '20.00,Debit'], [-2000, -3000, 90000], [5]],
    ['a card: purchases positive, payments negative', ['20.00,Debit', '30.00,Debit', '-50.00,Credit'], [-2000, -3000, 5000], []],
    ['credits are negative', ['20.00,Debit', '-50.00,Credit', '-60.00,Credit', '5.00,Credit'], [-2000, 5000, 6000], [5]],
    ['a tie of credits counts as positive', ['-50.00,Credit', '50.00,Credit'], [5000], [2]],
    ['DR and CR say it without a sign', ['20.00,Debit', '30.00 DR,Debit', '40.00 CR,Credit'], [-2000, -3000, 4000], []],
  ])('refuses a sign that breaks the convention of the file: %s', (_name, lines, amounts, errorLines) => {
    const { rows, errors } = typed(lines.map((l) => `01/02/2026,Shop,${l}`))
    expect(rows.map((r) => r.amount)).toEqual(amounts)
    expect(errors).toEqual(errorLines.map((line) => ({ line, reason: 'sign and debit/credit disagree' })))
  })

  it('reads a signed file the same with or without its type column', () => {
    const lines = ['01/02/2026,Shop,-20.00,Debit', '01/03/2026,Pay,900.00,Credit', '01/04/2026,Shop,-5.00,Debit']
    expect(typed(lines)).toEqual(typed(lines, { type: undefined }))
    expect(typed(lines).rows).toHaveLength(3)
  })

  it('refuses a type it does not know, or one the amount contradicts', () => {
    const { rows, errors } = typed([
      '01/02/2026,Shop,5.00,ACH', '01/02/2026,Shop,5.00,', '01/02/2026,Shop,5.00 CR,Debit', '01/02/2026,Shop,5.00dr,Credit',
      '01/02/2026,Shop,5.00 DR,Debit', '01/02/2026,Shop,5.00 CR,Credit', '01/02/2026,Shop,,Debit',
    ])
    expect(rows.map((r) => r.amount)).toEqual([-500, 500])
    expect(errors).toEqual([
      { line: 2, reason: 'type is not debit or credit' },
      { line: 3, reason: 'type is not debit or credit' },
      { line: 4, reason: 'amount and type disagree' },
      { line: 5, reason: 'amount and type disagree' },
      { line: 8, reason: NO_AMOUNT },
    ])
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

  it('does not merge rows that are shorter than the header or have no date', () => {
    const map = { ...SIGNED, amount: 'Amount' }
    const short = ['Date,Description,Amount,Note', '01/02/2026,"Shop,-1.00', '01/03/2026,Shop,-2.00', '01/04/2026,Bob",-3.00']
    const first = parseCsv(short.join('\n'), map, 'checking')
    expect(first.rows.map((r) => r.amount)).toEqual([-200, -300])
    expect(first.errors).toEqual([{ line: 2, reason: "quotes don't match" }])

    const undated = signed(['01/02/2026,"Shop,-1.00', 'Pending,Bob",-3.00'])
    expect(undated.rows).toEqual([])
    expect(undated.errors).toEqual([{ line: 2, reason: "quotes don't match" }, { line: 3, reason: "date can't be read" }])
  })

  it('does not hide an undated amount when the description comes last', () => {
    const { rows, errors } = parseCsv('Date,Amount,Description\n01/02/2026,-1.00,"Shop\nPending,-5.00\nBob"', SIGNED, 'checking')
    expect(rows).toEqual([])
    expect(errors.map((e) => e.line)).toEqual([2, 3, 4])
  })

  it('still reads a memo written on two lines', () => {
    const memo = signed(['01/02/2026,"Rent\nfor June",-900.00'])
    expect(memo.errors).toEqual([])
    expect(memo.rows).toMatchObject([{ amount: -90000, description: 'Rent for June' }])
    const balance = parseCsv('Date,Description,Amount,Balance\n01/02/2026,"Rent\nfor June",-900.00,100.00', SIGNED, 'checking')
    expect(balance.errors).toEqual([])
    expect(balance.rows).toMatchObject([{ amount: -90000, description: 'Rent for June' }])
    const last = parseCsv('Date,Description,Amount,Memo,Balance\n01/02/2026,Home,-900.00,"Rent\nfor June",100.00', SIGNED, 'checking')
    expect(last.errors).toEqual([])
    expect(last.rows).toMatchObject([{ amount: -90000, description: 'Home' }])
  })

  it('says when a chosen column name appears more than once', () => {
    const twice = (header: string, map = SIGNED) => parseCsv(`${header}\n01/02/2026,Shop,-1.00,-2.00`, map, 'checking')
    const refused = { rows: [], errors: [{ line: 1, reason: 'a chosen column name appears more than once' }] }
    expect(twice('Date,Description,Amount,Amount')).toEqual(refused)
    expect(twice('Date,Description,AMOUNT,amount')).toEqual(refused)
    expect(twice('Date,Description,AMOUNT,Amount').rows.map((r) => r.amount)).toEqual([-200])
    expect(twice('Date,Description,Amount,Other,Other').rows.map((r) => r.amount)).toEqual([-100])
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
    ['the type column is not in the file', 'Date,Description,Amount\n01/02/2026,Shop,-1.00', TYPED],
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
  const bad = fc.constantFrom('99/99/2026,Shop,-1.00', '01/02/2026,Shop,x', '01/02/2026,"Shop,-1.00', 'Total', '01/02/2026,Shop,0,,9', '01/02/2026,Shop,1.00,ACH')
  const line = fc.oneof(
    { weight: 6, arbitrary: good },
    { weight: 2, arbitrary: bad.map((text) => ({ kind: 'bad' as const, text })) },
    { weight: 1, arbitrary: fc.constantFrom('', ' ', ',,').map((text) => ({ kind: 'blank' as const, text })) },
  )

  type Style = 'signed' | 'typed' | 'signed and typed' | 'card'

  /** Commas only: the bad lines above are written that way. */
  const write = (l: typeof line extends fc.Arbitrary<infer T> ? T : never, style: Style) => {
    if (l.kind !== 'good') return l.text
    const start = `01/${two(l.day)}/2026,"${l.text.replaceAll('"', '""')}"`
    const dollars = (cents: number) => (cents / 100).toFixed(2)
    if (style === 'signed') return `${start},${dollars(l.cents)}`
    const written = { typed: Math.abs(l.cents), 'signed and typed': l.cents, card: -l.cents }[style]
    return `${start},${dollars(written)},${l.cents < 0 ? 'Debit' : 'Credit'}`
  }

  it('accounts for every row, and importing it again adds nothing', async () => {
    await fc.assert(
      fc.property(fc.array(line, { maxLength: 25 }), fc.constantFrom('\n', '\r\n'), fc.constantFrom<Style>('signed', 'typed', 'signed and typed', 'card'), (lines, eol, style) => {
        const map = style === 'signed' ? SIGNED : TYPED
        const text = [`Date,Description,Amount${style === 'signed' ? '' : ',Type'}`, ...lines.map((l) => write(l, style))].join('\n').replace(/\r\n?|\n/g, eol)
        const { rows, errors } = parseCsv(text, map, 'checking')

        expect(rows.map((r) => r.amount)).toEqual(lines.flatMap((l) => (l.kind === 'good' ? [l.cents] : [])))
        expect(errors).toHaveLength(lines.filter((l) => l.kind === 'bad').length)

        const seen = new Set(rows.map((r) => r.fingerprint))
        expect(seen.size).toBe(rows.length)
        expect(withoutExisting(parseCsv(text, map, 'checking').rows, seen)).toEqual([])
      }),
      RUNS,
    )
  })

  it('never throws, and never quotes the file in a reason', async () => {
    await fc.assert(
      fc.property(fc.string({ unit: fc.constantFrom('"', ',', '\n', '\r', '7', '/', '.', 'z'), maxLength: 60 }), (body) => {
        const { errors } = parseCsv(`Date,Description,Amount\n${body}`, SIGNED, 'checking')
        const reasons = ["date can't be read", "amount can't be read", NO_AMOUNT, 'more cells than the header', 'amount may be split by a comma', "quotes don't match"]
        for (const { reason } of errors) expect(reasons).toContain(reason)
      }),
      RUNS,
    )
  })
})

describe('money that is not in US dollars', () => {
  const map: CsvMap = { date: 'Date', description: 'Description', amount: 'Amount', dateFormat: 'YMD', flipSign: false }
  const read = (...lines: string[]) => parseCsv(lines.join('\n'), map, 'a')

  it('is refused by its currency column, row by row', () => {
    const { rows, errors } = read('Date,Description,Amount,Currency', '2026-01-02,Cafe,-4.00,EUR', '2026-01-03,Cafe,-5.00,usd', '2026-01-04,Cafe,-6.00,')
    expect(rows.map((r) => r.amount)).toEqual([-500, -600])
    expect(errors).toEqual([{ line: 2, reason: 'not in US dollars' }])
  })

  it('is refused by a sign or code in the amount', () => {
    const lines = ['-€4.00', '£4', '4.00 EUR', 'CAD 4.00', 'C$4.00'].map((a) => `2026-01-02,Cafe,${a}`)
    const { rows, errors } = read('Date,Description,Amount', ...lines, '2026-01-02,Cafe,abc', '2026-01-02,Cafe,US$4 x')
    expect(rows).toEqual([])
    expect(errors.map((e) => e.reason)).toEqual([...lines.map(() => 'not in US dollars'), "amount can't be read", "amount can't be read"])
  })
})

it('lineAt gives back a line as the file has it', () => {
  expect(lineAt('\uFEFFDate,Amount\r\n1/2/26,x', 2)).toBe('1/2/26,x')
  expect(lineAt('a', 9)).toBe('')
})
