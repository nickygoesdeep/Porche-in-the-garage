import { APP_NAME } from '../../../core/src/config.js'
import type { Cents } from '../../../core/src/types.js'
import type { ExportedTable } from '../../../data/exportRows.js'
import type { Row } from '../../../data/loadLedger.js'

const WHAT: Record<ExportedTable, string> = {
  profiles: 'Your timezone, check-in day and the random id of your calendar reminder',
  accounts: 'Your accounts',
  balance_snapshots: 'Balances you typed in',
  jobs: 'Your jobs',
  assignments: 'Money you moved between jobs. An empty job is "no job yet"',
  import_batches: 'The bank files you brought in',
  transactions: 'Your transactions',
  transaction_splits: "Which job each part of a transaction came from. An empty job is \"no job yet\"",
  merchant_rules: 'Your "always do this" rules',
  dismissed_suggestions: "The app's own suggestions you turned down",
  checkins: 'Your weekly check-ins',
  promises: 'Your weekly promises',
  agent_grants: 'The AIs you connected, and what each may do: "read" is look, and "suggest" or the older "edit" is look and suggest',
  agent_actions: 'Changes that came from connected AIs, with each row before and after',
  ai_suggestions: 'What connected AIs suggested, and what became of it. One is without its changes if it was declined or taken back',
  settled_keys: 'Saves that lost their connection and were then looked up',
}

/** Everything, as one file. `rows` goes in untouched, so that nothing is lost on the way. */
export function exportJson(rows: Record<ExportedTable, Row[]>, now: Date): string {
  const contents = Object.fromEntries(Object.entries(WHAT).map(([table, what]) => [table, { rows: rows[table as ExportedTable].length, what }]))
  const about = {
    app: APP_NAME,
    made: now.toISOString(),
    notes: [
      'Every row of yours that the app stores, just as it is stored.',
      'Amounts are whole cents: 1250 is $12.50. Money you owe or spent is negative.',
      'Dates are YYYY-MM-DD. Times are in UTC.',
      'Your email address and Google sign-in are kept by the sign-in service, and are not in this file.',
    ],
    contents,
  }
  return `${JSON.stringify({ about, data: rows }, null, 2)}\n`
}

/** Exact, with no rounding: "-42.05". */
const decimal = (cents: Cents): string => {
  const digits = String(Math.abs(cents)).padStart(3, '0')
  return `${cents < 0 ? '-' : ''}${digits.slice(0, -2)}.${digits.slice(-2)}`
}

const quoted = (cell: string): string => (/[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell)

/** A spreadsheet runs a cell starting with one of these as a formula, and a bank or an AI chose this text. */
const guarded = (cell: string): string => (/^[\t\r\n]|^\s*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]/.test(cell) ? `'${cell}` : cell)

const HEADINGS = [
  'Date', 'Account', 'Shop or person', 'Bank wording', 'Job', 'Amount', 'Transaction total', 'Transfer', 'Checked', 'In your money', 'Transaction id',
]
export const CSV_TABLES = ['accounts', 'jobs', 'transactions', 'transaction_splits'] as const

/** Transactions for a spreadsheet, oldest first. One split between jobs has a line for each, so that Amount adds up. */
export function transactionsCsv(rows: Record<(typeof CSV_TABLES)[number], Row[]>): string {
  const names = (all: Row[]) => new Map(all.map((r) => [r.id as string, r.name as string]))
  const accounts = names(rows.accounts)
  const jobs = names(rows.jobs)
  const partsOf = new Map<string, Row[]>()
  for (const s of rows.transaction_splits) partsOf.set(s.transaction_id, [...(partsOf.get(s.transaction_id) ?? []), s])
  const yesNo = (value: unknown) => (value ? 'Yes' : 'No')
  const lines = rows.transactions
    .toSorted((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1))
    .flatMap((t) => {
      // History, transfers and accounts kept only for net worth have no parts.
      const parts = partsOf.get(t.id)?.map((s) => ({ job: s.job_id === null ? 'No job yet' : (jobs.get(s.job_id) ?? ''), amount: s.amount as Cents }))
      return (parts ?? [{ job: '', amount: t.amount as Cents }]).map((part) => [
        t.date, guarded(accounts.get(t.account_id) ?? ''), guarded(t.merchant), guarded(t.description), guarded(part.job), decimal(part.amount), decimal(t.amount),
        yesNo(t.transfer_id), yesNo(t.confirmed), yesNo(t.counted), t.id,
      ])
    })
  // The mark at the start tells a spreadsheet that names may hold any letters.
  return `\uFEFF${[HEADINGS, ...lines].map((line) => `${line.map(quoted).join(',')}\r\n`).join('')}`
}
