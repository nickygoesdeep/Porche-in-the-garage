import type { Ledger } from '../../../core/src/types.js'
import type { AgentCall } from '../../../data/agentLog.js'
import type { Row } from '../../../data/loadLedger.js'
import type { Conflict } from '../../../data/undo.js'
import { netChanges, rowWords, splitsByTxn, yesNo, type Column, type Net } from './agentWords.js'
import { plainText } from './plainText.js'

/** Something the person has to decide about before a call can be undone. */
export interface Asked {
  conflict: Conflict
  title: string
  /** What it is now, where that differs from what it would go back to. For something added, from how it was added. */
  now: string
  /** What it would go back to. Null when it can't. */
  back: string | null
  whyNot: string | null
  /** The call added it, so that putting the old one back takes it away. */
  isNew: boolean
  /** The other half, when it is part of a transfer. */
  half: Half | null
}

interface Half {
  id: string
  name: string
  /** Whether undoing would take it away: never, whatever they say, or unless they keep it. */
  goes: 'never' | 'always' | 'unless_kept'
}

const UNKNOWN = "This can't be put back now."
const RESULTS: Record<string, string> = { open: 'None yet', kept: 'Kept', missed: 'Not this time' }
/** Those that undoing puts back. */
const PUT_BACK = ['date', 'description', 'merchant', 'confirmed', 'counted', 'debt_portion']

/** However the money with no job is split up, it is one sum, and a part of nothing is none. */
function plainParts(parts: Row[]): Row[] {
  const free = parts.filter((p) => p.job_id === null).reduce((sum, p) => sum + p.amount, 0)
  return [...parts.filter((p) => p.job_id !== null && p.amount !== 0), ...(free === 0 ? [] : [{ job_id: null, amount: free }])]
}

/** These, without one of each of those. */
function without(parts: Row[], those: Row[]): Row[] {
  const left = [...parts]
  for (const o of those) {
    const at = left.findIndex((p) => p.job_id === o.job_id && p.amount === o.amount)
    if (at >= 0) left.splice(at, 1)
  }
  return left
}

/**
 * What each conflict is, what it is now and what it would go back to, which only the log has. `isFresh` says that the
 * ledger was loaded after the conflicts: without that, nothing is said to be deleted or closed.
 */
export function askedWords(conflicts: Conflict[], call: AgentCall, l: Ledger, today: string, isFresh: boolean): Asked[] {
  const all = netChanges(call)
  const { day, money, account, jobsIn, payee, jobColumns, named } = rowWords(all, l, today)
  const logged = new Map(all.map((n) => [`${n.table} ${(n.after ?? n.before)!.id}`, n]))
  const splits = splitsByTxn(all)
  const byId = new Map(conflicts.map((c) => [c.id, c]))
  const halves = new Map<string, string[]>()
  for (const t of l.txns) if (t.transferId !== null) halves.set(t.transferId, [...(halves.get(t.transferId) ?? []), t.id])
  const txns = new Map(l.txns.map((t) => [t.id, t]))

  const text = (value: unknown) => plainText(value, 200) || 'Nothing'
  const txnColumns: Column[] = [
    ['splits', 'Job', (parts) => jobsIn(plainParts(parts as Row[]))], ['merchant', 'Shop or person', text], ['date', 'Date', day], ['amount', 'Amount', money],
    ['description', 'Bank wording', text], ['account_id', 'Account', account], ['confirmed', 'Checked', yesNo],
    ['counted', 'Counted in the balance', yesNo], ['debt_portion', 'Off the old balance', money], ['transfer_id', 'Part of a transfer', yesNo],
  ]
  const promiseColumns: Column[] = [['text', 'Promise', text], ['amount', 'Amount', money], ['result', 'Result', (r) => RESULTS[String(r)] ?? 'Something else']]
  const columnsOf = { transactions: txnColumns, jobs: [named, ...jobColumns], promises: promiseColumns }

  /** The row as it would be, or null when it would be gone. */
  function backTo({ table, id, leftAs, now }: Conflict): Row | null {
    const net = logged.get(`${table} ${id}`)
    if (net && !net.before) return null
    if (table !== 'transactions') return { ...now, ...net?.before }
    const parts = splits.get(id) ?? []
    const [were, left] = [parts.flatMap((p) => p.before ?? []), parts.flatMap((p) => p.after ?? [])]
    const kept = Object.fromEntries(PUT_BACK.flatMap((c) => (net?.before && c in net.before ? [[c, net.before[c]]] : [])))
    // A call can have written only some of the parts. The others stay.
    return { ...now, ...kept, splits: [...without(leftAs.splits, left), ...were] }
  }

  const jobs = new Set(l.jobs.map((j) => j.id))
  const isJobGone = (parts: Net[]): boolean => parts.some((p) => p.before && p.before.job_id !== null && !jobs.has(p.before.job_id))

  /** Each is checked against the rule in the database (0014) that it stands for. Where none is certain, none is given. */
  function whyNot({ table, id, leftAs, now }: Conflict): string {
    if (table === 'jobs') return 'This job is in use, so it has to stay.'
    if (table === 'promises') return now.result === 'open' ? UNKNOWN : 'This promise already has its result.'
    const net = logged.get(`transactions ${id}`)
    const isNew = net !== undefined && !net.before
    const isClosed = isFresh && l.accounts.some((a) => a.id === now.account_id && a.archived)
    if (isClosed && now.counted !== (isNew ? false : (net?.before?.counted ?? now.counted))) return 'Its account is closed, so its balance has to stay the same.'
    if (isNew) return UNKNOWN
    if (leftAs.amount !== now.amount) return "Its amount is different now, so what it was before doesn't fit."
    if (isFresh && isJobGone(splits.get(id) ?? [])) return 'The job it had before has been deleted.'
    if (leftAs.transfer_id !== now.transfer_id) return now.transfer_id === null ? "It's no longer part of a transfer." : "It's part of a transfer now."
    // The log has only its parts, so whether it was in the transfer already can't be told.
    const isChanged = jobsIn(plainParts(leftAs.splits)) !== jobsIn(plainParts(now.splits))
    if (!net && isChanged && now.transfer_id !== null) return "It's part of a transfer."
    return UNKNOWN
  }

  function halfOf({ table, id, now }: Conflict): Half | null {
    if (table !== 'transactions' || now.transfer_id === null) return null
    const other = txns.get(halves.get(now.transfer_id)?.find((h) => h !== id) ?? '')
    if (!other) return null
    const isAdded = logged.get(`transactions ${other.id}`)?.before === null
    const asked = byId.get(other.id)
    const goes = !isAdded || asked?.canPutBack === false ? 'never' : asked ? 'unless_kept' : 'always'
    return { id: other.id, name: `${payee(other)}, ${money(other.amount)}`, goes }
  }

  return conflicts.map((conflict): Asked => {
    const { table, now, leftAs, canPutBack } = conflict
    const back = backTo(conflict)
    const columns = columnsOf[table]
    const differs = ([column, , say]: Column) => say(now[column]) !== say((back ?? leftAs)[column])
    const inLine = (row: Row) => columns.filter(differs).map(([column, label, say]) => `${label}: ${say(row[column])}`).join(' · ')
    const title =
      table === 'transactions' ? `${payee(now)}, ${money(now.amount)}`
      : table === 'jobs' ? `The job "${plainText(now.name, 100)}"`
      : `The promise "${plainText(now.text, 500)}"`
    return {
      conflict,
      title,
      now: inLine(now),
      back: !canPutBack ? null : back === null ? "It's taken out again, as if it had never been added." : inLine(back) || "It's the same either way.",
      whyNot: canPutBack ? null : whyNot(conflict),
      isNew: back === null,
      half: halfOf(conflict),
    }
  })
}

/** What becomes of a transfer, given what they chose to put back: beside "Keep mine", and beside "Put the old one back". */
export function linkWords({ half, isNew }: Asked, putBack: ReadonlySet<string>): { mine: string | null; old: string | null } {
  if (!half) return { mine: null, old: null }
  const isGoing = half.goes === 'always' || (half.goes === 'unless_kept' && putBack.has(half.id))
  return {
    mine: isGoing ? 'The other half of its transfer goes, so it will no longer be linked.' : null,
    old: isNew && !isGoing ? `The other half of its transfer, ${half.name}, stays and will no longer be linked.` : null,
  }
}
