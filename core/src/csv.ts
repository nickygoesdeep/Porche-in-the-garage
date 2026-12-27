import Papa from 'papaparse'
import { parseAmount } from './amounts.js'
import { addDays } from './dates.js'
import { fingerprinter, tidyMerchant, tidyText } from './dedupe.js'
import { FIRST_DATE, LAST_DATE, lengthOf, MOST_CENTS, MOST_MAP, MOST_TEXT } from './limits.js'
import type { Cents } from './types.js'

/**
 * Which column holds what. Map either `amount`, or `debit` and/or `credit`, never both.
 * `type` goes with `amount`: the column that says debit or credit, which then decides the direction.
 * `flipSign` is for an amount column where purchases are positive. It leaves amounts marked CR or DR
 * alone, and does nothing when `type` is mapped.
 */
export interface CsvMap {
  date: string
  description: string
  amount?: string
  debit?: string
  credit?: string
  type?: string
  dateFormat: 'MDY' | 'DMY' | 'YMD'
  flipSign: boolean
}

/** A row read from a file, ready to import. `merchant` can be blank when the bank gave no description. */
export interface DraftTxn {
  date: string
  amount: Cents
  description: string
  merchant: string
  fingerprint: string
}

type DateFormat = CsvMap['dateFormat']

const TIME = '(?:[T\\s,]\\s*\\d{1,2}:\\d{2}(?::\\d{2}(?:\\.\\d+)?)?\\s*(?:[AP]M)?\\s*(?:Z|[+-]\\d{2}:?\\d{2})?)?'
const YEAR_LAST = new RegExp(`^(\\d{1,2})([/.-])(\\d{1,2})\\2(\\d{4}|\\d{2})${TIME}$`, 'i')
const YEAR_FIRST = new RegExp(`^(\\d{4}|\\d{2})([/.-])(\\d{1,2})\\2(\\d{1,2})${TIME}$`, 'i')

function parseDate(raw: string, format: DateFormat): string | null {
  const found = (format === 'YMD' ? YEAR_FIRST : YEAR_LAST).exec(raw.trim())
  if (!found) return null
  const [first, second, third] = [found[1]!, found[3]!, found[4]!]
  const [year, month, day] = {
    MDY: [third, first, second],
    DMY: [third, second, first],
    YMD: [first, second, third],
  }[format] as [string, string, string]
  const date = `${year.padStart(4, '20')}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
  // Feb 30 rolls over to March, so it doesn't come back the same.
  return addDays(date, 0) === date ? date : null
}

const FORMATS = ['MDY', 'DMY', 'YMD'] as const

/** The format that reads the most samples; month first when several read as many. */
export function guessDateFormat(samples: string[]): DateFormat {
  const read = (format: DateFormat) => samples.filter((s) => parseDate(s, format) !== null).length
  return FORMATS.reduce<DateFormat>((best, format) => (read(format) > read(best) ? format : best), 'MDY')
}

/** Usual column names, best first. Whole names only, so "Credit Card" is never a credit. */
const NAMES = {
  date: [
    'transaction date', 'trans date', 'date',
    'posted date', 'posting date', 'post date', 'date posted',
  ],
  description: ['description', 'transaction description', 'payee', 'merchant', 'merchant name', 'name', 'memo'],
  amount: ['amount', 'transaction amount', 'amount usd'],
  debit: ['debit', 'debits', 'debit amount', 'withdrawal', 'withdrawals', 'withdrawal amount'],
  credit: ['credit', 'credits', 'credit amount', 'deposit', 'deposits', 'deposit amount'],
}

const plain = (header: string): string => header.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

const findName = (headers: string[], names: string[]): string | undefined =>
  names.map((name) => headers.find((h) => plain(h) === name)).find((h) => h !== undefined)

/** The columns it recognises. Debit and credit together say which way money went, so they beat an amount. */
export function guessMap(headers: string[]): Partial<CsvMap> {
  const date = findName(headers, NAMES.date)
  const description = findName(headers, NAMES.description)
  const amount = findName(headers, NAMES.amount)
  const debit = findName(headers, NAMES.debit)
  const credit = findName(headers, NAMES.credit)
  const useAmount = amount !== undefined && (debit === undefined || credit === undefined)
  return {
    ...(date !== undefined && { date }),
    ...(description !== undefined && { description }),
    ...(useAmount && { amount }),
    ...(!useAmount && debit !== undefined && { debit }),
    ...(!useAmount && credit !== undefined && { credit }),
  }
}

const DELIMITERS = [',', ';', '\t']
/** More lines than any real cell has, so an unclosed quote can't swallow the file. */
const MAX_ROW_LINES = 20

const toLines = (text: string): string[] => text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)

/** One line as the file has it, counting from 1, for showing beside why it was refused. */
export const lineAt = (text: string, line: number): string => toLines(text)[line - 1] ?? ''

interface Row {
  cells: string[]
  /** Index of its first line, and of the line after its last. */
  start: number
  end: number
  /** Its quotes don't match, so the cells can't be trusted. */
  broken: boolean
}

/** One row at a time, so that a stray quote spoils only the line it is on. */
function readRow(lines: string[], start: number, delimiter: string): Row {
  const text = lines.slice(start, start + MAX_ROW_LINES).join('\n')
  const { data, errors } = Papa.parse(text, { delimiter, newline: '\n', preview: 1 })
  const cells = data[0] ?? []
  const broken = errors.some((e) => e.type === 'Quotes')
  const breaks = broken ? 0 : cells.join('').split('\n').length - 1
  return { cells: cells.map((c) => c.trim()), start, end: start + breaks + 1, broken }
}

const isBlank = (row: Row): boolean => !row.broken && row.cells.every((c) => c === '')

function findRow(lines: string[], delimiter: string, matches: (row: Row) => boolean, within = lines.length): Row | null {
  for (let at = 0; at < Math.min(within, lines.length); ) {
    const row = readRow(lines, at, delimiter)
    if (!row.broken && matches(row)) return row
    at = row.end
  }
  return null
}

const namesIn = (row: Row): string[] => row.cells.filter((c) => c !== '')

/** Lines to look through for a header before trying the whole file. */
const TOP_LINES = 50

/** The first row that looks like a header, or else the first row that isn't empty. */
function guessHeader(lines: string[]): { row: Row; delimiter: string } | null {
  const looksRight = ({ cells }: Row) => {
    const { date, ...others } = guessMap(cells)
    return date !== undefined && Object.keys(others).length > 0
  }
  const firstOf = (matches: (row: Row) => boolean, within?: number) =>
    DELIMITERS.flatMap((delimiter) => {
      const row = findRow(lines, delimiter, matches, within)
      return row ? [{ row, delimiter }] : []
    }).toSorted((a, b) => namesIn(b.row).length - namesIn(a.row).length)[0] ?? null
  return firstOf(looksRight, TOP_LINES) ?? firstOf(looksRight) ?? firstOf((row) => !isBlank(row))
}

export function readHeaders(text: string): string[] {
  const header = guessHeader(toLines(text))
  return header ? namesIn(header.row) : []
}

/** True for money out, false for money in, null when the word is neither. */
function isDebit(type: string): boolean | null {
  const word = type.toLowerCase()
  if (['debit', 'dr', 'd', 'withdrawal'].includes(word)) return true
  return ['credit', 'cr', 'c', 'deposit'].includes(word) ? false : null
}

/**
 * The columns and date format, judged from the names and every row. The type column is one where at
 * least half the values say debit or credit, unless the signs of the amounts already say the same.
 * `dateFormat` is left out when no single format reads every date.
 */
export function guessFromFile(text: string): Partial<CsvMap> {
  const lines = toLines(text)
  const header = guessHeader(lines)
  if (!header) return {}
  const headers = namesIn(header.row)
  const map = guessMap(headers)

  const rows: string[][] = []
  for (let at = header.row.end; at < lines.length; ) {
    const row = readRow(lines, at, header.delimiter)
    if (!row.broken) rows.push(row.cells)
    at = row.end
  }
  const valuesOf = (name: string) => {
    const index = header.row.cells.indexOf(name)
    return rows.map((cells) => cells[index] ?? '')
  }

  const { date, description, amount } = map
  const amounts = amount === undefined ? [] : valuesOf(amount).map(parseAmount)
  const isType = (name: string) => {
    const values = valuesOf(name)
    const debits = values.map(isDebit)
    const known = debits.filter((d) => d !== null).length
    const signsAgree = debits.every((d, i) => d === null || !amounts[i] || d === amounts[i] < 0)
    return known > 0 && known * 2 >= values.filter((v) => v !== '').length && !signsAgree
  }
  const type = headers.find((name) => ![date, description, amount].includes(name) && isType(name))

  const dates = date === undefined ? [] : valuesOf(date).filter((d) => FORMATS.some((f) => parseDate(d, f) !== null))
  const dateFormat = guessDateFormat(dates)
  const oneFormat = dates.length > 0 && dates.every((d) => parseDate(d, dateFormat) !== null)
  return { ...map, ...(type !== undefined && { type }), ...(oneFormat && { dateFormat }) }
}

interface Columns {
  date: number
  description: number
  amount: number
  debit: number
  credit: number
  type: number
}

interface Header {
  row: Row
  delimiter: string
  columns: Columns
}

/** Where a name is in a header: exactly as written if possible, or else in any case. */
function placesOf(name: string, { cells }: Row): number[] {
  const matching = (same: (cell: string) => boolean) => cells.flatMap((cell, i) => (same(cell) ? [i] : []))
  const exact = matching((cell) => cell === name.trim())
  return exact.length > 0 ? exact : matching((cell) => cell.toLowerCase() === name.trim().toLowerCase())
}

/** The first row that has every mapped column, or why there is none to use. */
function findHeader(lines: string[], map: CsvMap): Header | string {
  const missing = "the chosen columns aren't in this file"
  if ((map.amount === undefined) === (map.debit === undefined && map.credit === undefined)) return missing
  if (map.type !== undefined && map.amount === undefined) return missing
  const { date, description, amount, debit, credit, type } = map
  const wanted = Object.entries({ date, description, amount, debit, credit, type })
  for (const delimiter of DELIMITERS) {
    const row = findRow(lines, delimiter, (r) => wanted.every(([, name]) => name === undefined || placesOf(name, r).length > 0))
    if (!row) continue
    const places = wanted.map(([key, name]) => [key, name === undefined ? [-1] : placesOf(name, row)] as const)
    if (places.some(([, found]) => found.length > 1)) return 'a chosen column name appears more than once'
    const columns = Object.fromEntries(places.map(([key, [index]]) => [key, index])) as unknown as Columns
    return { row, delimiter, columns }
  }
  return missing
}

const amountColumns = ({ amount, debit, credit }: Columns): number[] => [amount, debit, credit].filter((i) => i >= 0)

/** How long the database finds the columns: it writes a space after each colon and comma. */
function mapLength(map: CsvMap): number {
  const fields = Object.values(map).filter((value) => value !== undefined).length
  return lengthOf(JSON.stringify(map)) + fields * 2 - 1
}

const NO_AMOUNT = 'no amount, so nothing to import'

const NUMBER_COLUMN = /\b(?:bal|balance|amount|debit|credit|withdrawal|deposit|fee|total|check|ref|reference)s?\b/

/** Whether an unquoted "1,204.00" may have become a 1 and a 204.00. */
const looksSplit = (cells: string[], index: number): boolean =>
  index >= 0 &&
  /^[-+\u2212]?\$?[-+\u2212]?\d{1,3}$/.test(cells[index] ?? '') &&
  /^\d{3}(?:\.\d{1,2})?\s*(?:[-\u2212]|CR|DR)?$/i.test(cells[index + 1] ?? '')

const SUFFIX = /(?:CR|DR)$/i

/** How this file writes its amounts, learned from all its rows. */
interface Habits {
  /** Debits, or credits, are mostly written as negative amounts. DR and CR rows say it in words, so they don't count. */
  negativeDebits: boolean
  negativeCredits: boolean
  /** Every amount has cents, leaving out any that look split. */
  alwaysCents: boolean
}

function learnHabits(rows: Row[], columns: Columns): Habits {
  const read = rows.filter((row) => !row.broken).map((row) => row.cells)
  const mostlyNegative = (debit: boolean) => {
    const amounts = read
      .filter((cells) => isDebit(cells[columns.type] ?? '') === debit && !SUFFIX.test(cells[columns.amount] ?? ''))
      .map((cells) => parseAmount(cells[columns.amount] ?? '') ?? 0)
    return amounts.filter((a) => a < 0).length > amounts.filter((a) => a > 0).length
  }
  const whole = read
    .flatMap((cells) => amountColumns(columns).filter((i) => !looksSplit(cells, i)).map((i) => cells[i] ?? ''))
    .filter((raw) => parseAmount(raw) !== null)
  return {
    negativeDebits: mostlyNegative(true),
    negativeCredits: mostlyNegative(false),
    alwaysCents: whole.length > 0 && whole.every((raw) => raw.includes('.')),
  }
}

const NOT_DOLLARS = 'not in US dollars'
/** Columns that name the currency of the row's own amount, not of what was paid abroad. */
const CURRENCY_NAMES = ['currency', 'currency code', 'ccy']
const DOLLARS = ['', 'USD', 'US$', '$', 'US DOLLAR', 'US DOLLARS']
/** The sign or code of another currency. */
const OTHER_CURRENCY = /[€£¥₹₩]|(?:^|[^A-Z])(?:EUR|GBP|CAD|AUD|NZD|JPY|CHF|MXN|INR|CNY|HKD|SGD|SEK|NOK|DKK|BRL|ZAR)(?:[^A-Z]|$)|(?<![A-Z])(?:CA?|AU?|NZ|HK|S|R)\$/i

const whyUnreadable = (raw: string): string => (OTHER_CURRENCY.test(raw) ? NOT_DOLLARS : "amount can't be read")

/** The signed amount of a row, or why it has none. */
function readAmount(cells: string[], columns: Columns, flipSign: boolean, habits: Habits): Cents | string {
  const cellAt = (index: number) => cells[index] ?? ''
  if (columns.amount >= 0) {
    const raw = cellAt(columns.amount)
    if (raw === '') return NO_AMOUNT
    const amount = parseAmount(raw)
    if (amount === null) return whyUnreadable(raw)
    if (amount === 0) return 'amount is zero'
    const inWords = SUFFIX.test(raw)
    if (columns.type < 0) return flipSign && !inWords ? -amount : amount
    const debit = isDebit(cellAt(columns.type))
    if (debit === null) return 'type is not debit or credit'
    if ((debit ? /CR$/i : /DR$/i).test(raw)) return 'amount and type disagree'
    const negative = debit ? habits.negativeDebits : habits.negativeCredits
    if (!inWords && amount < 0 !== negative) return 'sign and debit/credit disagree'
    return debit ? -Math.abs(amount) : Math.abs(amount)
  }
  const [debit, credit] = [columns.debit, columns.credit].map((i) => (cellAt(i) === '' ? 0 : parseAmount(cellAt(i))))
  if (debit == null || credit == null) return whyUnreadable(`${cellAt(columns.debit)} ${cellAt(columns.credit)}`)
  if (debit !== 0 && credit !== 0) return 'debit and credit are both filled'
  if (debit === 0 && credit === 0) return NO_AMOUNT
  return debit !== 0 ? -Math.abs(debit) : Math.abs(credit)
}

/**
 * Every row below the header that isn't blank becomes either a row or an error, never neither.
 * `line` counts from 1 in the file as downloaded. Reasons never repeat what the file says.
 */
export function parseCsv(
  text: string,
  map: CsvMap,
  accountId: string,
): { rows: DraftTxn[]; errors: { line: number; reason: string }[] } {
  if (mapLength(map) > MOST_MAP) return { rows: [], errors: [{ line: 1, reason: 'the column names are too long' }] }
  const lines = toLines(text)
  const header = findHeader(lines, map)
  if (typeof header === 'string') return { rows: [], errors: [{ line: 1, reason: header }] }

  const { delimiter, columns } = header
  const width = header.row.cells.findLastIndex((c) => c !== '') + 1
  const fingerprint = fingerprinter(accountId)
  const rows: DraftTxn[] = []
  const errors: { line: number; reason: string }[] = []

  const readDate = (cells: string[]) => parseDate(cells[columns.date] ?? '', map.dateFormat)
  /** The furthest column that a date or an amount can be in. */
  const reach = Math.max(columns.date, ...amountColumns(columns))
  /**
   * Two stray quotes can pair up and hide the rows between them inside one cell. A line whose first
   * cell closes the quote is the end of a real two-line cell; the cells after it are the row's own.
   */
  const hidesRows = (row: Row) =>
    lines.slice(row.start + 1, row.end).some((line) => {
      const raw = line.split(delimiter)
      const cells = raw.map((c) => c.replaceAll('"', ''))
      return readDate(cells) !== null || (cells.length > reach && !raw[0]!.trimEnd().endsWith('"'))
    })

  const found: Row[] = []
  for (let at = header.row.end; at < lines.length; ) {
    const row = readRow(lines, at, delimiter)
    const broken = row.broken || hidesRows(row)
    found.push({ ...row, broken })
    at = broken ? at + 1 : row.end
  }
  const habits = learnHabits(found, columns)
  const currency = header.row.cells.findIndex((c) => CURRENCY_NAMES.includes(plain(c)))

  /** Adds the row, or says why it can't. */
  const addRow = ({ cells }: Row): string | null => {
    // The cell after an amount belongs there only when the row isn't too long and its column holds numbers.
    const longer = cells.length > header.row.cells.length
    const fitsAfter = (i: number) => !longer && NUMBER_COLUMN.test(plain(header.row.cells[i + 1] ?? ''))
    if (amountColumns(columns).some((i) => looksSplit(cells, i) && (habits.alwaysCents || !fitsAfter(i)))) {
      return 'amount may be split by a comma'
    }
    if (cells.slice(width).some((c) => c !== '')) return 'more cells than the header'
    const date = readDate(cells)
    if (date === null) return "date can't be read"
    if (date < FIRST_DATE) return 'date is too long ago'
    if (date > LAST_DATE) return 'date is too far away'
    if (currency >= 0 && !DOLLARS.includes((cells[currency] ?? '').toUpperCase())) return NOT_DOLLARS
    const amount = readAmount(cells, columns, map.flipSign, habits)
    if (typeof amount === 'string') return amount
    if (Math.abs(amount) > MOST_CENTS) return 'amount is over a billion dollars'
    const raw = cells[columns.description] ?? ''
    const description = tidyText(raw)
    const merchant = tidyMerchant(raw)
    if (Math.max(lengthOf(description), lengthOf(merchant)) > MOST_TEXT) return 'description is over 1,000 characters'
    rows.push({ date, amount, description, merchant, fingerprint: fingerprint(date, amount, description) })
    return null
  }

  if (readDate(header.row.cells) !== null) {
    errors.push({ line: header.row.start + 1, reason: 'used as the column names, but looks like a transaction' })
  }
  for (const row of found) {
    const reason = row.broken ? "quotes don't match" : isBlank(row) ? null : addRow(row)
    if (reason !== null) errors.push({ line: row.start + 1, reason })
  }
  return { rows, errors }
}
