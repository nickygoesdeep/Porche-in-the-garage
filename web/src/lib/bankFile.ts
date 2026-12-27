import { guessFromFile, parseCsv, readHeaders, type CsvMap, type DraftTxn } from '../../../core/src/csv.js'

/** The most one import can hold. The database saves an import in one go and has to finish within seconds. */
export const MAX_ROWS = 5_000
const MAX_BYTES = 5_000_000

const SAVE_AS_CSV = 'Open it, save or export it as CSV, and choose that file.'
/** What a file really is, by how it starts, when it is one of the usual wrong ones. */
const NOT_CSV: [start: RegExp, problem: string][] = [
  [/^(PK\u0003\u0004|\u00d0\u00cf\u0011\u00e0)/, `That's a spreadsheet, not a CSV. ${SAVE_AS_CSV}`],
  [/^%PDF/, "That's a PDF. Look for a CSV download on your bank's site."],
  [/^\s*(OFXHEADER|<\?OFX|<OFX|!Type:)/i, "That's another kind of bank file. Look for a CSV download on your bank's site."],
  [/^\s*<(!doctype|html)/i, "That's a web page, not a CSV. Look for a CSV download on your bank's site."],
]

/** The file as text, or why it can't be used, in words that never repeat what is in it. */
export function readBankFile(bytes: Uint8Array): { text: string; guessedEncoding: boolean } | { problem: string } {
  if (isTooBig(bytes.length)) return { problem: TOO_BIG }
  const start = String.fromCharCode(...bytes.subarray(0, 100))
  const wrong = NOT_CSV.find(([pattern]) => pattern.test(start))
  if (wrong) return { problem: wrong[1] }

  const { text, guessedEncoding } = decode(bytes)
  if (text.trim() === '') return { problem: 'That file is empty.' }
  if (text.includes('\0') || readHeaders(text).length < 2) return { problem: `That isn't a CSV file. Look for a CSV download on your bank's site.` }
  // Each row is at least a line, so this can't let too many through.
  if (text.split(/\r\n|\r|\n/).filter((line) => line.trim() !== '').length > MAX_ROWS + 1) {
    return { problem: `That file has more than ${MAX_ROWS.toLocaleString('en-US')} rows. ${SHORTER}` }
  }
  return { text, guessedEncoding }
}

/** Asked before a file is read, so that a huge one never is. */
export const isTooBig = (bytes: number): boolean => bytes > MAX_BYTES

const SHORTER = 'Download a shorter stretch of time and import it in parts.'
export const TOO_BIG = `That file is over 5 MB. ${SHORTER}`

function decode(bytes: Uint8Array): { text: string; guessedEncoding: boolean } {
  const [a, b] = bytes
  if (a === 0xff && b === 0xfe) return { text: new TextDecoder('utf-16le').decode(bytes), guessedEncoding: false }
  if (a === 0xfe && b === 0xff) return { text: new TextDecoder('utf-16be').decode(bytes), guessedEncoding: false }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), guessedEncoding: false }
  } catch {
    // Not UTF-8. The person is told, and sees the names before anything is saved.
    return { text: new TextDecoder('windows-1252').decode(bytes), guessedEncoding: true }
  }
}

/** Columns that may still have some to choose. */
export type Columns = Partial<CsvMap>

const isUsed = (map: Columns) => [map.date, map.description, map.amount, map.debit, map.credit, map.type].filter((name) => name !== undefined)

/** The columns used last time for this account if the file still has them all, or else a guess. The dates are always this file's own. */
export function chooseColumns(text: string, last: CsvMap | null): Columns {
  const guess = guessFromFile(text)
  const headers = readHeaders(text)
  if (!last || !isUsed(last).every((name) => headers.includes(name))) return guess
  const { dateFormat: _, ...columns } = last
  const { dateFormat } = last.date === guess.date ? guess : last
  return { ...columns, ...(dateFormat && { dateFormat }) }
}

/** What has to be chosen before the file can be read. */
export function missingColumns(map: Columns): ('date' | 'description' | 'amount' | 'dateFormat')[] {
  const hasAmount = map.amount !== undefined || map.debit !== undefined || map.credit !== undefined
  return [
    ...(map.date === undefined ? ['date' as const] : []),
    ...(map.description === undefined ? ['description' as const] : []),
    ...(hasAmount ? [] : ['amount' as const]),
    ...(map.dateFormat === undefined ? ['dateFormat' as const] : []),
  ]
}

/** The same columns with money in and out the other way round, or null when a column of words decides. */
export function swapDirections(map: CsvMap): CsvMap | null {
  if (map.type !== undefined) return null
  if (map.amount !== undefined) return { ...map, flipSign: !map.flipSign }
  return { ...map, debit: map.credit, credit: map.debit }
}

/** Every amount in the file is positive and nothing says which way money went, so the person has to. */
export const hasOneSign = (map: CsvMap, rows: DraftTxn[]): boolean =>
  map.amount !== undefined && map.type === undefined && rows.length > 0 && rows.every((r) => (map.flipSign ? r.amount < 0 : r.amount > 0))

/** The dates read just as well with the day first as with the month first, so only the person can tell. */
export function isDateUnclear(text: string, map: CsvMap): boolean {
  if (map.dateFormat === 'YMD') return false
  const badDates = (dateFormat: CsvMap['dateFormat']) => parseCsv(text, { ...map, dateFormat }, '').errors.filter((e) => e.reason === "date can't be read").length
  return badDates('MDY') === badDates('DMY')
}
