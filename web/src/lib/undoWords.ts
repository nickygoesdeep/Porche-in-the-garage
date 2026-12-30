import type { Ledger } from '../../../core/src/types.js'
import type { AgentCall, Kept } from '../../../data/agentLog.js'
import type { Row } from '../../../data/loadLedger.js'
import type { Conflict } from '../../../data/undo.js'
import { netChanges, rowWords, splitsByTxn, yesNo, type Column, type Net } from './agentWords.js'
import { plainText } from './plainText.js'

/** Something the person has to decide about before a call can be undone. */
export interface Asked {
  conflict: Conflict
  title: string
  /** What it is now, where that differs from what it would go back to. For something added, from how it was added. */
  now: Said[]
  /** What it would go back to. Null when it can't. */
  back: string[] | null
  whyNot: string | null
  /** The call added it, so that putting the old one back takes it away. */
  isNew: boolean
  /** The other half, when it is part of a transfer. */
  half: Half | null
}

/** One fact, on its own line: a name can hold anything, even what looks like another fact. */
interface Said {
  text: string
  /** Not so any more once the other half of its transfer goes. */
  ends: boolean
}

interface Half {
  id: string
  name: string
  /** What the other half would lose by staying alone. Null when undoing puts that back too. */
  loses: string[] | null
  /** Whether undoing would take it away: never, whatever they say, or unless they keep it. */
  goes: 'never' | 'always' | 'unless_kept'
}

/** Above a question that has to be asked again. */
export const AGAIN = "Something changed again after you chose, so this isn't undone yet. Look again."

const UNKNOWN = "This can't be put back now."
const RESULTS: Record<string, string> = { open: 'None yet', kept: 'Kept', missed: 'Not this time' }
/** Those that undoing puts back. */
const PUT_BACK = ['date', 'description', 'merchant', 'confirmed', 'counted', 'debt_portion']

const UNREADABLE = "This version of the app can't show what this was."

/** What the database makes of half of a transfer when the other half goes (`private.unlink` in 0003). */
const unlinked = (row: Row): Row => ({ ...row, transfer_id: null, confirmed: false, debt_portion: 0, splits: [{ job_id: null, amount: row.amount }] })

/** The same in words, but only what isn't so already. */
const lostAlone = (row: Row): string[] => [
  'will no longer be linked',
  ...(plainParts(row.splits).some((p) => p.job_id !== null) ? ['has no job'] : []),
  ...(row.debt_portion > 0 ? ['no longer comes off the old balance'] : row.debt_portion < 0 ? ['no longer adds to the old balance'] : []),
  ...(row.confirmed ? ['needs checking again'] : []),
]
const list = new Intl.ListFormat('en-US')

/** What the log says of one that is undone. */
export const undoneWords = (kept: Kept, when: string): string =>
  kept === 'all' ? 'You kept all of it, so nothing was put back' : kept === 'some' ? 'Undone, except what you kept' : `Undone ${when}`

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
    // The conflict has the row as it was asked about. The ledger has one that nobody asked about.
    const row = asked?.now ?? { amount: other.amount, confirmed: other.confirmed, debt_portion: other.debtPortion, splits: other.splits.map((s) => ({ job_id: s.jobId, amount: s.amount })) }
    const isPutBack = !asked && (logged.has(`transactions ${other.id}`) || splits.has(other.id))
    return { id: other.id, name: `${payee(other)}, ${money(other.amount)}`, goes, loses: isPutBack ? null : lostAlone(row) }
  }

  function titleOf({ table, now }: Conflict): string {
    if (table === 'transactions') return `${payee(now)}, ${money(now.amount)}`
    return table === 'jobs' ? `The job "${plainText(now.name, 100)}"` : `The promise "${plainText(now.text, 500)}"`
  }

  /** What it is and what it was, where they differ. */
  function facts({ table, now, leftAs }: Conflict, back: Row | null): Pick<Asked, 'now'> & { back: string[] } {
    const other = back ?? leftAs
    const alone = table === 'transactions' ? unlinked(now) : now
    const lines = columnsOf[table].flatMap(([column, label, say]) => {
      const [is, was] = [say(now[column]), say(other[column])]
      return is === was ? [] : [{ now: { text: `${label}: ${is}`, ends: say(alone[column]) !== is }, back: `${label}: ${was}` }]
    })
    return { now: lines.map((x) => x.now), back: lines.map((x) => x.back) }
  }

  return conflicts.map((conflict): Asked => {
    const { table, id, canPutBack } = conflict
    const isNew = logged.get(`${table} ${id}`)?.before === null
    const same = { conflict, title: titleOf(conflict), whyNot: canPutBack ? null : whyNot(conflict), isNew, half: halfOf(conflict) }
    const taken = ["It's taken out again, as if it had never been added."]
    try {
      const { now, back } = facts(conflict, backTo(conflict))
      return { ...same, now, back: !canPutBack ? null : isNew ? taken : back.length > 0 ? back : ["It's the same either way."] }
    } catch (error) {
      // They can still choose. One old row must not take the page with it.
      console.warn('no words for what is asked', error instanceof Error ? error.name : 'unknown')
      const isInBack = canPutBack && !isNew
      return { ...same, now: isInBack ? [] : [{ text: UNREADABLE, ends: false }], back: !canPutBack ? null : isNew ? taken : [UNREADABLE] }
    }
  })
}

/**
 * What to say beside "Keep mine", and beside "Put the old one back" where that can be chosen, given what they chose to put
 * back. Half of a transfer whose other half goes doesn't stay as it is, whoever's it was.
 */
export function choiceWords({ conflict, now, back, whyNot, half, isNew }: Asked, putBack: ReadonlySet<string>): { mine: string[]; old: string[] | null } {
  const isGoing = half !== null && (half.goes === 'always' || (half.goes === 'unless_kept' && putBack.has(half.id)))
  const mine = now.filter((said) => !(isGoing && said.ends)).map((said) => said.text)
  if (whyNot) mine.push(whyNot)
  if (isGoing) mine.push(`The other half of its transfer goes, so it ${list.format(lostAlone(conflict.now))}.`)
  if (mine.length === 0) mine.push('As it is now.')
  if (!back) return { mine, old: null }
  const old = [...back]
  if (isGoing && !isNew) old.push('The other half of its transfer goes, so it will no longer be linked.')
  if (half && !isGoing && isNew) {
    const loses = half.loses && !putBack.has(half.id) ? half.loses : ['will no longer be linked']
    old.push(`The other half of its transfer, ${half.name}, stays. It ${list.format(loses)}.`)
  }
  return { mine, old }
}
