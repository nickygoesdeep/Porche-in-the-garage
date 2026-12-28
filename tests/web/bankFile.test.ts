import { describe, expect, it } from 'vitest'
import { guessFromFile, parseCsv, type CsvMap } from '../../core/src/csv.js'
import { chooseColumns, hasOneSign, isDateUnclear, MAX_ROWS, missingColumns, readBankFile, swapDirections } from '../../web/src/lib/bankFile.js'

const bytes = (text: string) => new TextEncoder().encode(text)
const CSV = 'Date,Description,Amount\n2026-01-02,Cafe,-4.00\n'

describe('readBankFile', () => {
  it('reads UTF-8, UTF-16 and older encodings, and says when it had to guess', () => {
    expect(readBankFile(bytes(CSV))).toEqual({ text: CSV, guessedEncoding: false })
    const utf16 = new Uint8Array(new Uint16Array([0xfeff, ...[...CSV].map((c) => c.charCodeAt(0))]).buffer)
    expect(readBankFile(utf16)).toEqual({ text: CSV, guessedEncoding: false })
    const old = bytes(CSV.replace('Cafe', 'Caf#'))
    old[old.indexOf(35)] = 0xe9
    expect(readBankFile(old)).toEqual({ text: CSV.replace('Cafe', 'Café'), guessedEncoding: true })
  })

  it('refuses what is not a CSV, in words that say what to do', () => {
    const problem = (data: Uint8Array) => (readBankFile(data) as { problem: string }).problem
    for (const empty of ['', '  \n\n', '\uFEFF']) expect(problem(bytes(empty))).toMatch(/empty/)
    expect(problem(bytes('PK\u0003\u0004stuff'))).toMatch(/spreadsheet.*CSV/i)
    expect(problem(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2]))).toMatch(/spreadsheet.*CSV/i)
    expect(problem(bytes('%PDF-1.7 ...'))).toMatch(/PDF.*CSV/)
    expect(problem(bytes('OFXHEADER:100\nDATA:OFXSGML'))).toMatch(/CSV/)
    expect(problem(bytes('<!doctype html><html>'))).toMatch(/web page.*CSV/)
    expect(problem(new Uint8Array([1, 2, 0, 4, 0, 0, 9]))).toMatch(/isn't a CSV/)
    expect(problem(bytes('just some words\nand more of them'))).toMatch(/isn't a CSV/)
  })

  it('refuses a file that is too big, and says the limit', () => {
    const lines = (n: number) => bytes('Date,Description,Amount\n' + '2026-01-02,Cafe,-4.00\n'.repeat(n))
    expect('text' in readBankFile(lines(MAX_ROWS))).toBe(true)
    expect(readBankFile(lines(MAX_ROWS + 1))).toEqual({ problem: expect.stringContaining('5,000') })
    expect(readBankFile(new Uint8Array(6_000_000).fill(65))).toEqual({ problem: expect.stringContaining('5 MB') })
  })
})

describe('columns', () => {
  const map: CsvMap = { date: 'Date', description: 'Description', amount: 'Amount', dateFormat: 'MDY', flipSign: true }

  it('are the ones used last time when the file still has them, or else guessed', () => {
    expect(chooseColumns(CSV, map)).toEqual({ ...map, dateFormat: 'YMD' })
    expect(chooseColumns('Date,Description,Amount\n01/13/2026,Cafe,4\n', map)).toEqual(map)
    expect(chooseColumns('Date,Payee,Amount\n01/13/2026,Cafe,4\n', map)).toEqual({ date: 'Date', description: 'Payee', amount: 'Amount', dateFormat: 'MDY' })
  })

  it('say which are still to choose', () => {
    expect(missingColumns(map)).toEqual([])
    expect(missingColumns({ date: 'Date', dateFormat: 'MDY' })).toEqual(['description', 'amount'])
    expect(missingColumns({ ...map, dateFormat: undefined })).toEqual(['dateFormat'])
    expect(missingColumns({ ...map, amount: undefined, credit: 'In' })).toEqual([])
  })

  it('swap money in and out, whichever way the file says it', () => {
    expect(swapDirections(map)).toEqual({ ...map, flipSign: false })
    const two: CsvMap = { date: 'Date', description: 'D', debit: 'Out', credit: 'In', dateFormat: 'MDY', flipSign: false }
    expect(swapDirections(two)).toEqual({ ...two, debit: 'In', credit: 'Out' })
    expect(swapDirections({ ...two, credit: undefined })).toEqual({ ...two, debit: undefined, credit: 'Out' })
    // A column that says debit or credit decides, so there is nothing to swap.
    expect(swapDirections({ ...map, type: 'Type' })).toBeNull()
  })
})

it('hasOneSign is true only for an amount column that never says which way money went', () => {
  const read = (text: string, over: Partial<CsvMap> = {}) => {
    const map = { flipSign: false, dateFormat: 'YMD', ...guessFromFile(text), ...over } as CsvMap
    return hasOneSign(map, parseCsv(text, map, 'a').rows)
  }
  const file = (...amounts: string[]) => ['Date,Description,Amount', ...amounts.map((a) => `2026-01-02,Cafe,${a}`)].join('\n')
  expect(read(file('4.00', '5.00'))).toBe(true)
  expect(read(file('4.00', '5.00'), { flipSign: true })).toBe(true)
  expect(read(file('4.00', '-5.00'))).toBe(false)
  expect(read(file('-4.00', '-5.00'))).toBe(false)
  expect(read(file())).toBe(false)
  expect(read('Date,Description,Debit,Credit\n2026-01-02,Cafe,4.00,')).toBe(false)
})

it('isDateUnclear is true only when day first and month first both fit', () => {
  const unclear = (...dates: string[]) =>
    isDateUnclear(['Date,Description,Amount', ...dates.map((d) => `${d},Cafe,-4`)].join('\n'), { date: 'Date', description: 'Description', amount: 'Amount', dateFormat: 'MDY', flipSign: false })
  expect(unclear('01/02/2026', '03/04/2026')).toBe(true)
  expect(unclear('01/02/2026', '01/13/2026')).toBe(false)
  expect(isDateUnclear(CSV, { date: 'Date', description: 'Description', amount: 'Amount', dateFormat: 'YMD', flipSign: false })).toBe(false)
})
