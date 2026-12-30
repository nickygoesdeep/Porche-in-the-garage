import { formatDay, formatDueDay } from '../../../core/src/dates.js'
import { MOST_NAME } from '../../../core/src/limits.js'
import { formatCents } from '../../../core/src/money.js'
import type { Ledger } from '../../../core/src/types.js'
import type { AgentCall } from '../../../data/agentLog.js'
import type { Row } from '../../../data/loadLedger.js'
import { plainText } from './plainText.js'

export interface Fact {
  label: string
  /** Null for something new. */
  before: string | null
  after: string
}
/** One thing an AI did, in words. */
export interface ChangeWords {
  title: string
  facts: Fact[]
}

export const KINDS: Record<string, string> = { bill: 'Bill', spending: 'Spending', goal: 'Goal', debt: 'Debt' }
export const REPEATS: Record<string, string> = {
  weekly: 'Every week', biweekly: 'Every two weeks', monthly: 'Every month', quarterly: 'Every three months', yearly: 'Every year',
}
export const yesNo = (value: unknown) => (value ? 'Yes' : 'No')
const text = (value: unknown) => plainText(value, 120) || 'Nothing'

/** One row over the whole call, from how it was first to how it was last. */
export interface Net {
  table: string
  before: Row | null
  after: Row | null
}

export function netChanges(call: AgentCall): Net[] {
  const byRow = new Map<string, Net>()
  for (const { table, before, after } of call.changes) {
    const key = `${table} ${(after ?? before)?.id}`
    const known = byRow.get(key)
    if (known) known.after = after
    else byRow.set(key, { table, before, after })
  }
  return [...byRow.values()].filter((n) => n.before || n.after)
}

/** The parts that a call wrote, by the transaction they are of. */
export function splitsByTxn(all: Net[]): Map<string, Net[]> {
  const byTxn = new Map<string, Net[]>()
  for (const n of all) {
    if (n.table !== 'transaction_splits') continue
    const id: string = (n.after ?? n.before)!.transaction_id
    const known = byTxn.get(id)
    if (known) known.push(n)
    else byTxn.set(id, [n])
  }
  return byTxn
}

export type Column = [column: string, label: string, say: (value: unknown) => string]

/**
 * How to say what the rows of one call hold. Names in them may be an AI's own, so all of it is plain text. `all` is
 * what the call changed, because a job that it added may be gone by now.
 */
export function rowWords(all: Net[], l: Ledger, today: string) {
  const jobs = new Map<string, string>([
    ...all.filter((n) => n.table === 'jobs').map((n): [string, string] => [(n.after ?? n.before)!.id, (n.after ?? n.before)!.name]),
    ...l.jobs.map((j): [string, string] => [j.id, j.name]),
  ])
  const accounts = new Map(l.accounts.map((a) => [a.id, a.name]))
  const jobName = (id: string | null, none: string, gone: string): string => {
    const name = id === null ? none : jobs.get(id)
    return name === undefined ? gone : plainText(name, MOST_NAME)
  }
  const dated = (format: typeof formatDay) => (date: unknown) =>
    typeof date !== 'string' ? 'None' : /^\d{4}-\d{2}-\d{2}$/.test(date) ? format(date, today) : plainText(date, 20)
  const [day, due] = [dated(formatDay), dated(formatDueDay)]
  const money = (cents: unknown) => (typeof cents === 'number' ? formatCents(cents) : 'None')
  const account = (id: unknown) => plainText(accounts.get(id as string) ?? 'A removed account', MOST_NAME)
  const jobsIn = (parts: Row[]): string => {
    const name = (r: Row) => jobName(r.job_id, 'No job yet', 'A removed job')
    return parts.length === 0 ? 'No job yet' : parts.length === 1 ? name(parts[0]!) : parts.map((r) => `${name(r)} ${money(r.amount)}`).toSorted().join(', ')
  }
  const payee = (row: Row): string => plainText(row.merchant, 60) || plainText(row.description, 60) || 'a transaction with no name'
  const jobColumns: Column[] = [
    ['kind', 'Kind', (kind) => KINDS[String(kind)] ?? 'Other'], ['account_id', 'Pays off', account], ['target', 'Amount', money], ['due_date', 'Due', due],
    ['repeat', 'Repeats', (repeat) => REPEATS[String(repeat)] ?? 'No'], ['paid_through', 'Marked paid up to', day],
    ['payments_after', 'Payments counted after', day], ['archived', 'Archived', yesNo],
  ]
  return { day, money, account, jobName, jobsIn, payee, jobColumns, named: ['name', 'Name', (name) => plainText(name, MOST_NAME)] as Column }
}

/** What one call changed, with what each thing was before. */
export function changeWords(call: AgentCall, l: Ledger, today: string): ChangeWords[] {
  const all = netChanges(call)
  const { day, money, account, jobName, jobsIn, payee, jobColumns, named } = rowWords(all, l, today)

  /** Those that differ, or for something new, those that hold anything. */
  const facts = ({ before, after }: Net, columns: Column[]): Fact[] =>
    columns
      .filter(([column]) => (before ? before[column] !== after?.[column] : ![null, undefined, false, ''].includes(after?.[column])))
      .map(([column, label, say]) => ({ label, before: before && say(before[column]), after: after ? say(after[column]) : 'Removed' }))

  /** What else about a new transaction decides the figures. An AI can set these only as it adds one. */
  const effects = (row: Row): Fact[] => {
    const said: Fact[] = []
    const debt: number = row.debt_portion ?? 0
    if (debt !== 0) said.push({ label: debt > 0 ? 'Off the old balance' : 'Added to the old balance', before: null, after: money(Math.abs(debt)) })
    // Only on the day an account starts could it be either, so on later days a counted one goes without saying.
    const isFirstDay = l.accounts.some((a) => a.id === row.account_id && a.startDate === row.date)
    if (row.counted === false) said.push({ label: 'Counted', before: null, after: 'No, the starting balance already includes it' })
    else if (isFirstDay) said.push({ label: 'Counted', before: null, after: "Yes, the starting balance doesn't include it" })
    return said
  }

  // One call can write thousands of rows, so each is looked up and not searched for.
  const rows = new Map(all.filter((n) => n.table === 'transactions').map((n) => [(n.after ?? n.before)!.id, n]))
  const splits = splitsByTxn(all)
  const txns = new Map(splits.size === 0 ? [] : l.txns.map((t) => [t.id, t]))

  const words: ChangeWords[] = []
  const told = new Set<string>()
  for (const n of all) {
    const row = (n.after ?? n.before)!
    if (n.table === 'jobs') {
      const verb = !n.before ? 'Added' : !n.after ? 'Removed' : 'Changed'
      words.push({
        title: `${verb} the job "${plainText((n.before ?? row).name, MOST_NAME)}"`,
        facts: facts(n, n.before ? [named, ...jobColumns] : jobColumns),
      })
    } else if (n.table === 'assignments') {
      const end = (id: string | null) => jobName(id, 'no job yet', 'a removed job')
      words.push({
        title: `${n.after ? 'Moved' : 'Took back'} ${money(row.amount)} from ${end(row.from_job_id)} to ${end(row.to_job_id)}`,
        facts: facts(n, [['date', 'Date', day]]),
      })
    } else if (n.table === 'transactions' || n.table === 'transaction_splits') {
      const id: string = n.table === 'transactions' ? row.id : row.transaction_id
      if (told.has(id)) continue
      told.add(id)
      const own = rows.get(id)
      const parts = splits.get(id) ?? []
      const job = { label: 'Job', before: own && !own.before ? null : jobsIn(parts.flatMap((p) => p.before ?? [])), after: jobsIn(parts.flatMap((p) => p.after ?? [])) }
      // Approving writes the parts again even when they are the same.
      const jobs: Fact[] = parts.length === 0 || job.before === job.after ? [] : [job]
      const known = own ? (own.before ?? own.after) : txns.get(id)
      const name = known && payee(known)
      if (own && !own.before) {
        words.push({
          title: `Added ${money(known!.amount)} at ${name}`,
          facts: [...facts(own, [['date', 'Date', day], ['account_id', 'Account', account], ['description', 'Bank wording', text]]), ...effects(own.after ?? {}), ...jobs],
        })
      } else {
        const what = known ? `${name}, ${money(known.amount)}` : 'a transaction'
        words.push({
          title: own ? `Changed ${what}` : `Changed the job of ${what}`,
          facts: [...(own ? facts(own, [['merchant', 'Shop or person', text], ['confirmed', 'Checked', yesNo]]) : []), ...jobs],
        })
      }
    } else if (n.table === 'promises') {
      words.push({ title: `${n.after ? 'Made' : 'Removed'} the promise "${text(row.text)}"`, facts: [] })
    } else {
      words.push({ title: 'Changed something this version of the app has no words for', facts: [] })
    }
  }
  return words
}

/** The log is years of rows. One that can't be read must not take the others with it, and can still be undone. */
export function wordsOrNone(call: AgentCall, l: Ledger, today: string): ChangeWords[] {
  try {
    return changeWords(call, l, today)
  } catch (error) {
    console.warn('no words for a logged change', error instanceof Error ? error.name : 'unknown')
    return [{ title: "This version of the app can't show what this changed", facts: [] }]
  }
}

/** All of a change in one line: the first thing it did, and how many more. */
export const inShort = ([first, ...rest]: ChangeWords[]): string =>
  !first ? 'nothing' : `${first.title}${rest.length > 0 ? `, and ${rest.length.toLocaleString('en-US')} more` : ''}`
