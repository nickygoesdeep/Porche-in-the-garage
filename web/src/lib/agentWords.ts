import { formatDay } from '../../../core/src/dates.js'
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
const yesNo = (value: unknown) => (value ? 'Yes' : 'No')
const text = (value: unknown) => plainText(value, 120) || 'Nothing'

/** One row over the whole call, from how it was first to how it was last. */
interface Net {
  table: string
  before: Row | null
  after: Row | null
}

function netChanges(call: AgentCall): Net[] {
  const byRow = new Map<string, Net>()
  for (const { table, before, after } of call.changes) {
    const key = `${table} ${(after ?? before)?.id}`
    const known = byRow.get(key)
    if (known) known.after = after
    else byRow.set(key, { table, before, after })
  }
  return [...byRow.values()].filter((n) => n.before || n.after)
}

/** What one call changed, with what each thing was before. Names in it may be an AI's own, so all of it is plain text. */
export function changeWords(call: AgentCall, l: Ledger, today: string): ChangeWords[] {
  const all = netChanges(call)
  const jobsHere = new Map(all.filter((n) => n.table === 'jobs').map((n) => [(n.after ?? n.before)!.id, (n.after ?? n.before)!.name]))
  const jobName = (id: string | null, none: string, gone: string): string => {
    const name = id === null ? none : (l.jobs.find((j) => j.id === id)?.name ?? jobsHere.get(id))
    return name === undefined ? gone : plainText(name, 60)
  }
  const day = (date: unknown) => (typeof date === 'string' ? formatDay(date, today) : 'None')
  const money = (cents: unknown) => (typeof cents === 'number' ? formatCents(cents) : 'None')

  /** Those that differ, or for something new, those that hold anything. */
  const facts = ({ before, after }: Net, columns: [column: string, label: string, say: (value: unknown) => string][]): Fact[] =>
    columns
      .filter(([column]) => (before ? before[column] !== after?.[column] : ![null, undefined, false, ''].includes(after?.[column])))
      .map(([column, label, say]) => ({ label, before: before && say(before[column]), after: after ? say(after[column]) : 'Removed' }))

  const account = (id: unknown) => plainText(l.accounts.find((a) => a.id === id)?.name ?? 'A removed account', 60)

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

  const splits = all.filter((n) => n.table === 'transaction_splits')
  const splitsOf = (id: string) => splits.filter((n) => (n.after ?? n.before)!.transaction_id === id)
  const jobsIn = (parts: (Row | null)[]): string => {
    const rows = parts.filter((r) => r !== null)
    const name = (r: Row) => jobName(r.job_id, 'No job yet', 'A removed job')
    return rows.length === 0 ? 'No job yet' : rows.length === 1 ? name(rows[0]!) : rows.map((r) => `${name(r)} ${money(r.amount)}`).toSorted().join(', ')
  }

  const words: ChangeWords[] = []
  const told = new Set<string>()
  for (const n of all) {
    const row = (n.after ?? n.before)!
    if (n.table === 'jobs') {
      const verb = !n.before ? 'Added' : !n.after ? 'Removed' : 'Changed'
      words.push({
        title: `${verb} the job "${plainText((n.before ?? row).name, 60)}"`,
        facts: facts(n, [
          ...(n.before ? [['name', 'Name', text] as [string, string, typeof text]] : []),
          ['kind', 'Kind', (kind) => KINDS[String(kind)] ?? 'Other'], ['account_id', 'Pays off', account], ['target', 'Amount', money], ['due_date', 'Due', day],
          ['repeat', 'Repeats', (repeat) => REPEATS[String(repeat)] ?? 'No'], ['paid_through', 'Marked paid up to', day],
          ['payments_after', 'Payments counted after', day], ['archived', 'Archived', yesNo],
        ]),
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
      const own = all.find((o) => o.table === 'transactions' && (o.after ?? o.before)!.id === id)
      const parts = splitsOf(id)
      const job = { label: 'Job', before: own && !own.before ? null : jobsIn(parts.map((p) => p.before)), after: jobsIn(parts.map((p) => p.after)) }
      // Approving writes the parts again even when they are the same.
      const jobs: Fact[] = parts.length === 0 || job.before === job.after ? [] : [job]
      const known = own ? (own.before ?? own.after) : l.txns.find((t) => t.id === id)
      const name = known && (plainText(known.merchant, 60) || plainText(known.description, 60) || 'a transaction with no name')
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
