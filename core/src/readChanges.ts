import type { JobPatch } from './changeJob.js'
import { addDays } from './dates.js'
import { tidyText } from './dedupe.js'
import { FIRST_DATE, LAST_DATE, lengthOf, MOST_CENTS, MOST_NAME, MOST_TEXT } from './limits.js'
import { plainWords } from './plainWords.js'
import type { Promise_ } from './promises.js'
import type { Cents, Job, Repeat, Split } from './types.js'

/**
 * One change that a connected AI suggests. The person may have edited it since. `inStart` matters on the account's first
 * day, as in `placeOf`; null when nobody has said.
 */
export type Change =
  | { type: 'add_transaction'; accountId: string; date: string; amount: Cents; description: string; jobId: string | null; inStart: boolean | null }
  | { type: 'give_jobs'; txnId: string; splits: Split[] }
  | { type: 'add_job'; name: string; kind: Job['kind']; target: Cents | null; dueDate: string | null; repeat: Repeat | null; accountId: string | null }
  | { type: 'change_job'; jobId: string; patch: JobPatch }
  | { type: 'move'; fromJobId: string | null; toJobId: string | null; amount: Cents }
  /** `text` only for `own_words`. */
  | { type: 'promise'; kind: Promise_['kind']; targetId: string | null; amount: Cents | null; text: string | null }

export type Of<T extends Change['type']> = Extract<Change, { type: T }>

/** As the database keeps it: every field it knows, null when it wasn't sent. */
type Row = Record<string, any>

const isId = (v: unknown): boolean => typeof v === 'string' && v !== ''
const isDate = (v: unknown): boolean =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= FIRST_DATE && v <= LAST_DATE && addDays(v, 0) === v
const isCents = (v: unknown): v is Cents => Number.isSafeInteger(v) && Math.abs(v as Cents) <= MOST_CENTS
const isAbove = (v: unknown, least: Cents): boolean => isCents(v) && v > least
const isText = (v: unknown, most: number): boolean => typeof v === 'string' && v.trim() !== '' && lengthOf(v) <= most
const isOneOf = (v: unknown, all: string[]): boolean => typeof v === 'string' && all.includes(v)

const KINDS: Job['kind'][] = ['bill', 'spending', 'goal', 'debt']
const REPEATS: Repeat[] = ['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly']
/** Characters in a promise, as the database has it. */
const MOST_PROMISE = 500

/** What a job's own fields may hold, whether it is new or changed. */
const JOB_FIELDS: Record<string, (v: unknown) => boolean> = {
  name: (v) => isText(v, MOST_NAME),
  target: (v) => v === null || isAbove(v, -1),
  dueDate: (v) => v === null || isDate(v),
  repeat: (v) => v === null || isOneOf(v, REPEATS),
}
/** Those an AI may suggest changing, by their names in the database. Closing a job is for people. */
const CHANGEABLE: Record<string, string> = { name: 'name', target: 'target', due_date: 'dueDate', repeat: 'repeat' }

/** Whether every value is there and is one that could be saved, whatever the ledger holds. The types are not taken at their word. */
export function isWhole(c: Change): boolean {
  switch (c.type) {
    case 'add_transaction':
      return isId(c.accountId) && isDate(c.date) && isCents(c.amount) && c.amount !== 0 && isText(c.description, MOST_TEXT)
        && (c.jobId === null || isId(c.jobId)) && (c.inStart === null || typeof c.inStart === 'boolean')
    case 'give_jobs':
      return isId(c.txnId) && c.splits.length > 0 && c.splits.every((s) => (s.jobId === null || isId(s.jobId)) && isCents(s.amount) && s.amount !== 0)
    case 'add_job':
      return isOneOf(c.kind, KINDS) && Object.entries(JOB_FIELDS).every(([field, fits]) => fits(c[field as 'name']))
        && (c.accountId === null ? c.kind !== 'debt' : isId(c.accountId))
    case 'change_job': {
      const fields = Object.entries(c.patch)
      return isId(c.jobId) && fields.length > 0 && fields.every(([field, value]) => JOB_FIELDS[field]?.(value) ?? false)
    }
    case 'move':
      return [c.fromJobId, c.toJobId].every((id) => id === null || isId(id)) && isAbove(c.amount, 0)
    case 'promise':
      if (c.kind === 'own_words') return isText(c.text, MOST_PROMISE)
      return isOneOf(c.kind, ['pay_debt', 'save', 'limit']) && isId(c.targetId) && isAbove(c.amount, 0)
  }
}

/** An AI's own text as it is shown, so that nothing else is saved. Anything that isn't text stays as it is, to be refused. */
const plain = (v: unknown): any => (typeof v === 'string' ? plainWords(v) : v)
const onOneLine = (v: unknown): any => (typeof v === 'string' ? tidyText(plainWords(v)) : v)

/** The fields that this type of change uses, still unchecked. Null for a type that isn't known, or lists that aren't lists. */
function toChange(r: Row): Change | null {
  switch (r.type) {
    case 'add_transaction':
      return {
        type: r.type, accountId: r.account_id, date: r.date, amount: r.amount, description: plain(r.description), jobId: r.job_id ?? null, inStart: r.in_start ?? null,
      }
    case 'give_jobs':
      if (!Array.isArray(r.splits)) return null
      return { type: r.type, txnId: r.transaction_id, splits: r.splits.map((s: Row | null) => ({ jobId: s?.job_id ?? null, amount: s?.amount })) }
    case 'add_job':
      return {
        type: r.type, name: onOneLine(r.name), kind: r.kind, target: r.target ?? null, dueDate: r.due_date ?? null, repeat: r.repeat ?? null, accountId: r.account_id ?? null,
      }
    case 'change_job':
      if (!Array.isArray(r.fields) || !r.fields.every((f) => typeof f === 'string' && Object.hasOwn(CHANGEABLE, f))) return null
      return {
        type: r.type, jobId: r.job_id,
        patch: Object.fromEntries(r.fields.map((f: string) => [CHANGEABLE[f], f === 'name' ? onOneLine(r[f]) : (r[f] ?? null)])),
      }
    case 'move':
      return { type: r.type, fromJobId: r.from_job_id ?? null, toJobId: r.to_job_id ?? null, amount: r.amount }
    case 'promise': {
      if (r.kind === 'own_words') return { type: r.type, kind: r.kind, targetId: null, amount: null, text: onOneLine(r.text) }
      return { type: r.type, kind: r.kind, targetId: r.kind === 'pay_debt' ? r.account_id : r.job_id, amount: r.amount, text: null }
    }
    default:
      return null
  }
}

/** Null when it holds anything this version of the app can't read. Never throws. */
export function readChanges(content: unknown): Change[] | null {
  if (!Array.isArray(content) || content.length === 0) return null
  const changes = content.map((r: Row | null | undefined) => (r ? toChange(r) : null))
  // A new job takes its suggestion's id, so there is room for one.
  if (changes.filter((c) => c?.type === 'add_job').length > 1) return null
  // And one change for each job and each purchase, as the database has it.
  const about = changes.flatMap((c) => (c?.type === 'change_job' ? [`job ${c.jobId}`] : c?.type === 'give_jobs' ? [`purchase ${c.txnId}`] : []))
  if (new Set(about).size < about.length) return null
  return changes.every((c) => c !== null && isWhole(c)) ? (changes as Change[]) : null
}
