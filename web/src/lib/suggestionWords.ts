import type { Change, Worked } from '../../../core/src/aiSuggestions.js'
import { placeOf } from '../../../core/src/activity.js'
import { effects } from '../../../core/src/changes.js'
import { formatDay, formatDueDay } from '../../../core/src/dates.js'
import { tidyMerchant } from '../../../core/src/dedupe.js'
import type { Double } from '../../../core/src/doubles.js'
import { accountsInOrder, jobsInOrder } from '../../../core/src/listOrder.js'
import { MOST_NAME, MOST_TEXT } from '../../../core/src/limits.js'
import { formatCents } from '../../../core/src/money.js'
import { promiseTitle } from '../../../core/src/promises.js'
import type { Of } from '../../../core/src/readChanges.js'
import { billStatus } from '../../../core/src/shortfall.js'
import type { Job, Ledger, Split } from '../../../core/src/types.js'
import type { MovedFigure } from '../ui/FigureTable.js'
import { KINDS, REPEATS, type ChangeWords, type Fact } from './agentWords.js'
import { effectWords } from './effectWords.js'
import { plainText } from './plainText.js'
import { count } from './signed.js'

/** Nothing that would be saved may be cut: a name as long as it can be, and a description in full on a line of its own. */
const NAME = MOST_NAME
const PAYEE = 60
const PROMISE = 500
type NewJobs = ReadonlyMap<string, Job>

/** A change in words. `quote` is the AI's own text, in full, for a promise that is nothing else. */
export interface SuggestedWords extends ChangeWords {
  quote?: string
}

const isNew = (label: string, after: string): Fact => ({ label, before: null, after })
/** What it is now beside what is suggested. When those are the same, that is worth saying too. */
const against = (label: string, before: string, after: string): Fact =>
  before === after ? isNew(label, `${after}, as it is now`) : { label, before, after }

/** One of another year has that year with it: "Jun 20" could be the one to come. */
const pastDay = (date: string, today: string) => (date.slice(0, 4) === today.slice(0, 4) ? formatDay(date, today) : formatDueDay(date, today))

/** What a suggested purchase, or money in, may be the same as. */
export function doubleWords(d: Double, today: string): string {
  const what = [plainText(d.name, PAYEE), formatCents(Math.abs(d.amount)), pastDay(d.date, today)].filter((part) => part !== '').join(', ')
  return `${d.isWaiting ? 'This may be the same as in another suggestion here' : 'You may have this already'}: ${what}`
}

/** Every figure that is different afterwards, the free money first. */
export function movedFigures({ after, freeMoney, balances, jobs }: Pick<Worked, 'after' | 'freeMoney' | 'balances' | 'jobs'>): MovedFigure[] {
  const moved = (label: string, { from, to }: { from: number; to: number }): MovedFigure => ({ label, now: from, after: to })
  return [
    ...(freeMoney.from === freeMoney.to ? [] : [moved('Free money', freeMoney)]),
    ...accountsInOrder(after.accounts).flatMap((a) => balances.filter((b) => b.accountId === a.id).map((b) => moved(`${plainText(a.name, NAME)} balance`, b))),
    ...jobsInOrder(after.jobs).flatMap((j) => jobs.filter((h) => h.jobId === j.id).map((h) => moved(`${plainText(j.name, NAME)} holds`, h))),
  ]
}

/** The same in words. */
export const figureFacts = (w: Parameters<typeof movedFigures>[0]): Fact[] =>
  movedFigures(w).map(({ label, now, after }) => ({ label, before: formatCents(now), after: formatCents(after) }))

/**
 * What each suggested change would do, in the order they came, without the figures that move. `newJobs` are those only
 * suggested so far, by id. Names in it may be an AI's own, so all of it is plain text.
 */
export function changeWords(changes: Change[], w: Worked, l: Ledger, today: string, newJobs: NewJobs = new Map()): SuggestedWords[] {
  const money = (cents: number | null) => (cents === null ? 'None' : formatCents(cents))
  const dueDay = (date: string | null) => (date === null ? 'None' : formatDueDay(date, today))
  const day = (date: string) => pastDay(date, today)
  const jobOf = (id: string) => l.jobs.find((j) => j.id === id) ?? newJobs.get(id)
  const jobName = (id: string | null, none: string, gone = 'a removed job'): string =>
    id === null ? none : plainText((jobOf(id) ?? w.after.jobs.find((j) => j.id === id))?.name ?? gone, NAME)
  const jobFact = (id: string | null) => jobName(id, 'No job yet', 'A removed job')
  const jobsIn = (splits: Split[]): string =>
    splits.length === 1 ? jobFact(splits[0]!.jobId) : splits.map((s) => `${jobFact(s.jobId)} ${money(Math.abs(s.amount))}`).toSorted().join(', ')

  function newJob(c: Of<'add_job'>): ChangeWords {
    const account = c.accountId && (l.accounts.find((a) => a.id === c.accountId)?.name ?? 'A removed account')
    return {
      title: `New job: ${plainText(c.name, NAME)}`,
      facts: [
        isNew('Kind', KINDS[c.kind]!),
        ...(account ? [isNew('Pays off', plainText(account, NAME))] : []),
        ...(c.target === null ? [] : [isNew('Amount', money(c.target))]),
        ...(c.dueDate === null ? [] : [isNew('Due', dueDay(c.dueDate))]),
        ...(c.repeat === null ? [] : [isNew('Repeats', REPEATS[c.repeat]!)]),
      ],
    }
  }

  function jobChange({ jobId, patch }: Of<'change_job'>): ChangeWords {
    const title = `Change the job "${jobName(jobId, '')}"`
    const job = jobOf(jobId)
    if (!job) return { title, facts: [] }
    const { name, target, dueDate, repeat } = patch
    // A bill is known by when it is next due. The first time may be years ago.
    const due = (job.kind === 'bill' ? billStatus(job, l).nextDue : null) ?? job.dueDate
    const often = (value: typeof job.repeat) => (value === null ? 'No' : REPEATS[value]!)
    return {
      title,
      facts: [
        ...(name === undefined ? [] : [against('Name', plainText(job.name, NAME), plainText(name, NAME))]),
        ...(target === undefined ? [] : [against('Amount', money(job.target), money(target))]),
        ...(dueDate === undefined ? [] : [against('Due', dueDay(due), dueDay(dueDate))]),
        ...(repeat === undefined ? [] : [against('Repeats', often(job.repeat), often(repeat))]),
      ],
    }
  }

  function newRow(c: Of<'add_transaction'>): ChangeWords {
    const { account, isFirstDay, isHistory } = placeOf(l, { ...c, inStart: c.inStart ?? false })
    const name = plainText(account?.name ?? 'A removed account', NAME)
    const counted =
      isHistory ? `No, it is from before ${name} started here`
      : !isFirstDay || c.inStart === null ? null
      : c.inStart ? 'No, the starting balance already includes it'
      : "Yes, the starting balance doesn't include it"
    const payee = plainText(tidyMerchant(c.description), PAYEE)
    const inFull = plainText(c.description, MOST_TEXT)
    return {
      title: `${c.amount < 0 ? 'Purchase' : 'Money in'}: ${payee}, ${money(Math.abs(c.amount))}`,
      facts: [
        ...(payee.toLowerCase() === inFull.toLowerCase() ? [] : [isNew('Description', inFull)]),
        isNew('Date', day(c.date)),
        isNew('Account', name),
        ...(c.amount > 0 && c.jobId === null ? [] : [isNew('Job', jobFact(c.jobId))]),
        ...(counted === null ? [] : [isNew('Counted', counted)]),
      ],
    }
  }

  function jobsFor({ txnId, splits }: Of<'give_jobs'>): ChangeWords {
    const txn = l.txns.find((t) => t.id === txnId)
    if (!txn) return { title: 'Job for a purchase that is gone', facts: [] }
    const name = plainText(txn.merchant, NAME) || plainText(txn.description, NAME) || 'a purchase with no name'
    return {
      title: `Job for ${name}, ${money(Math.abs(txn.amount))}`,
      facts: [isNew('Date', day(txn.date)), against('Job', jobsIn(txn.splits), jobsIn(splits)), ...(txn.confirmed ? [] : [against('Checked', 'No', 'Yes')])],
    }
  }

  function move({ fromJobId, toJobId, amount }: Of<'move'>): ChangeWords {
    const from = fromJobId === null ? '' : ` from ${jobName(fromJobId, '')}`
    return { title: `Move ${money(amount)}${from} to ${jobName(toJobId, 'free money')}`, facts: [] }
  }

  function promise(c: Of<'promise'>): SuggestedWords {
    if (c.kind === 'own_words') return { title: 'Promise for this week', facts: [], quote: plainText(c.text, PROMISE) }
    return {
      title: `Promise: ${plainText(promiseTitle({ ...c, text: '' }, w.after), PROMISE)}`,
      facts: w.payTold === null || c.kind !== 'pay_debt' ? [] : [isNew('To pay in all, with new charges', money(w.payTold))],
    }
  }

  return changes.map((c) => {
    switch (c.type) {
      case 'add_job': return newJob(c)
      case 'change_job': return jobChange(c)
      case 'add_transaction': return newRow(c)
      case 'give_jobs': return jobsFor(c)
      case 'move': return move(c)
      case 'promise': return promise(c)
    }
  })
}

/** The same with the figures that move: beside the change when it is the only one, and otherwise added up at the end. */
export function suggestionWords(changes: Change[], w: Worked, l: Ledger, today: string, newJobs?: NewJobs): SuggestedWords[] {
  const words = changeWords(changes, w, l, today, newJobs)
  const figures = figureFacts(w)
  if (words.length === 1) return [{ ...words[0]!, facts: [...words[0]!.facts, ...figures] }]
  return figures.length === 0 ? words : [...words, { title: 'Altogether', facts: figures }]
}

/** Whether each change says what it does. One that doesn't can't be approved: nothing is saved that wasn't on screen. */
export const isAllShown = (changes: Change[], words: SuggestedWords[]): boolean =>
  changes.every((c, i) => c.type === 'move' || (c.type === 'promise' && c.kind !== 'own_words') || words[i]!.facts.length > 0 || Boolean(words[i]!.quote))

/** What a change says once others are saved before it, where that is not what its own card says. */
export function differing(card: SuggestedWords[], later: SuggestedWords[]): ChangeWords[] {
  return later.flatMap(({ title, facts }, i) => {
    const known = new Set(card[i]!.facts.map((f) => JSON.stringify(f)))
    const others = facts.filter((f) => !known.has(JSON.stringify(f)))
    return others.length > 0 || title !== card[i]!.title ? [{ title, facts: others }] : []
  })
}

/** Everything known about a purchase on one line. */
export const inLine = (facts: Fact[]): string => facts.map((f) => `${f.label}: ${f.after}${f.before === null ? '' : ` (now ${f.before})`}`).join(' · ')

/** What a whole suggestion is called: its one change, or how many there are. */
export function headline(changes: Change[], words: ChangeWords[]): string {
  if (changes.length === 1) return words[0]!.title
  if (changes.every((c) => c.type === 'add_transaction')) return `${count(changes.length, 'purchase')}${changes.some((c) => c.amount > 0) ? ' or money in' : ''}`
  if (changes.every((c) => c.type === 'give_jobs')) return `Jobs for ${count(changes.length, 'purchase')}`
  return count(changes.length, 'change')
}

/** Everything a card says and what approving it would save, to tell whether either is different by now. */
export function onScreen(changes: Change[], w: Worked, l: Ledger, today: string, newJobs?: NewJobs): string {
  // Two jobs with one name load in no useful order.
  const words = suggestionWords(changes, w, l, today, newJobs).map(({ title, facts, quote }) => [title, quote, facts.map((f) => JSON.stringify(f)).toSorted()])
  const elsewhere = effectWords(w.after, effects(l, w.after), today, 'will').map((line) => line.text).toSorted()
  return JSON.stringify([w.writes, w.problems, words, elsewhere])
}
