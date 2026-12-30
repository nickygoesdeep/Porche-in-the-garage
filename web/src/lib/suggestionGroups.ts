import { inOrder, readChanges, workOut, workOutAll, type Change, type Worked } from '../../../core/src/aiSuggestions.js'
import { likelyDoubles } from '../../../core/src/doubles.js'
import { MOST_NAME } from '../../../core/src/limits.js'
import type { Promise_ } from '../../../core/src/promises.js'
import type { Job, Ledger } from '../../../core/src/types.js'
import type { AiSuggestion } from '../../../data/aiSuggestions.js'
import { plainText } from './plainText.js'

/** One change in a suggestion as the person has it now. */
export interface Part {
  change: Change
  /** The person left it out. */
  out: boolean
  /** Nobody has said whether the starting balance includes it, so the person is asked if that matters. */
  asks: boolean
  /** The job a purchase was to have. One already in the starting balance can't have any, so it waits here in case of a new answer. */
  jobId: string | null
  /** The person typed something else than what was suggested. */
  isMine: boolean
}
/** What the person changed, by suggestion. Only on this page: nothing of it is saved until they approve. */
export type Edits = ReadonlyMap<string, Part[]>

export interface Item {
  s: AiSuggestion
  /** Null when this version of the app can't read it. */
  parts: Part[] | null
}

/** The suggestions of one piece of work, in the order to save them. */
export interface Group {
  id: string
  items: Item[]
  /** The first of them, as many as are worked out and drawn at once. */
  shown: Item[]
  isOpen: boolean
}

/**
 * An AI can leave 200 suggestions of 100 changes, and working all of that out would freeze the page. So groups past the
 * first of these are closed until asked for, and a group larger than this shows the rest as its first are decided.
 */
const MOST_SUGGESTIONS = 20
const MOST_CHANGES = 500

const startOf = (change: Change): Part => ({ change, out: false, isMine: false, ...purchaseOf(change) })
const purchaseOf = (c: Change) => ({ asks: c.type === 'add_transaction' && c.inStart === null, jobId: c.type === 'add_transaction' ? c.jobId : null })

/** The part with what the person typed in place of it. */
export function changed(part: Part, change: Change): Part {
  const { asks, jobId } = purchaseOf(change)
  const isInStart = change.type === 'add_transaction' && change.inStart === true
  return { ...part, change, isMine: part.isMine || change !== part.change, asks: part.asks || asks, jobId: isInStart ? part.jobId : jobId }
}

/** The part once the person said whether the starting balance already includes it. */
export const answered = (part: Part, inStart: boolean): Part =>
  part.change.type === 'add_transaction' ? { ...part, change: { ...part.change, inStart, jobId: inStart ? null : part.jobId } } : part

/** Those that would be saved. */
export const keptOf = (parts: Part[]): Change[] => parts.filter((p) => !p.out).map((p) => p.change)

export function toItems(suggestions: AiSuggestion[], edits: Edits): Item[] {
  return suggestions.map((s) => ({ s, parts: edits.get(s.id) ?? readChanges(s.content)?.map(startOf) ?? null }))
}

const sizeOf = ({ parts }: Item): number => parts?.length ?? 0

/** As many as may be looked at together, and always at least one. */
function firstOf(items: Item[]): Item[] {
  let changes = 0
  const end = items.findIndex((item, i) => (changes += sizeOf(item)) > MOST_CHANGES ? i > 0 : i >= MOST_SUGGESTIONS)
  return end < 0 ? items : items.slice(0, end)
}

/** Oldest first, as the suggestions are. */
export function toGroups(items: Item[], opened: ReadonlySet<string>): Group[] {
  const byGroup = new Map<string, Item[]>()
  for (const item of items) {
    const known = byGroup.get(item.s.groupId)
    if (known) known.push(item)
    else byGroup.set(item.s.groupId, [item])
  }
  const all = new Map(items.map((item) => [item.s.id, item]))
  let [suggestions, changes, isFull] = [0, 0, false]
  return [...byGroup].map(([id, those], at) => {
    const ordered = those.length === 1 ? those : inOrder(those.map((i) => i.s)).map((s) => all.get(s.id)!)
    const shown = firstOf(ordered)
    suggestions += shown.length
    changes += shown.reduce((sum, item) => sum + sizeOf(item), 0)
    isFull ||= at > 0 && (suggestions > MOST_SUGGESTIONS || changes > MOST_CHANGES)
    return { id, items: ordered, shown, isOpen: !isFull || opened.has(id) }
  })
}

export interface Around {
  today: string
  hasOpenPromise: boolean
  /** New jobs still waiting, by the suggestion that would add them. */
  waitingJobs: Map<string, string>
  /** The same ones as they would be. */
  newJobs: ReadonlyMap<string, Job>
  /** What may be there already, by suggestion and then by its place among the changes kept. */
  doubles: ReturnType<typeof likelyDoubles>
}

/** The job that a suggestion would add, by the id it would have: the suggestion's own. */
export function newJobsOf(id: string, changes: Change[]): Map<string, Job> {
  return new Map(
    changes.flatMap((c): [string, Job][] => {
      if (c.type !== 'add_job') return []
      const { type: _, ...job } = c
      return [[id, { ...job, id, archived: false, paidThrough: null, paymentsAfter: null }]]
    }),
  )
}

/** What there is besides the ledger that a suggestion depends on. */
export function around(items: Item[], promises: Promise_[], today: string, l: Ledger): Around {
  const newJobs = new Map(items.flatMap(({ s, parts }) => [...newJobsOf(s.id, keptOf(parts ?? []))]))
  const waitingJobs = new Map([...newJobs].map(([id, { name }]) => [id, plainText(name, MOST_NAME)]))
  const doubles = likelyDoubles(items.map(({ s, parts }) => ({ id: s.id, changes: keptOf(parts ?? []) })), l)
  return { today, hasOpenPromise: promises.some((p) => p.result === 'open'), waitingJobs, newJobs, doubles }
}

/** One that can be read, with what approving it would do. */
export interface Look {
  s: AiSuggestion
  changes: Change[]
  worked: Worked
  /** The ledger that was worked out on. */
  on: Ledger
}

/** Each of these by itself, on the figures there are now. */
export const lookAtEach = (items: Item[], l: Ledger, ctx: Around): Map<string, Look> =>
  new Map(
    items.flatMap(({ s, parts }): [string, Look][] => {
      if (!parts) return []
      const changes = keptOf(parts)
      return [[s.id, { s, changes, worked: workOut(changes, l, { ...ctx, suggestionId: s.id }), on: l }]]
    }),
  )

/** All of these one after another, each on what the last one left, and what they come to. */
export function lookAtAll(items: Item[], l: Ledger, ctx: Around): { each: Look[]; total: ReturnType<typeof workOutAll>['total'] } {
  const all = items.flatMap(({ s, parts }) => (parts ? [{ s, id: s.id, changes: keptOf(parts) }] : []))
  const { each, total } = workOutAll(all, l, ctx)
  let on = l
  const looks = all.map(({ s, changes }): Look => {
    const look = { s, changes, worked: each.get(s.id)!, on }
    // One with a problem can't be approved, so it leaves nothing behind.
    if (look.worked.problems.length === 0) on = look.worked.after
    return look
  })
  return { each: looks, total }
}
