import { jobAvailable } from './ledger.js'
import { billStatus, isSpread, outstanding, shortfall, spentFrom } from './shortfall.js'
import type { Cents, Job, Ledger } from './types.js'

/**
 * - `open`: nothing to judge it by, such as a bill with no date, or a target with no date.
 * - `short`: a bill that needs more money by its date.
 * - `overdue`: its date has passed. `short` says whether it still needs money.
 * - `saving`: needs `short` this month to be ready by its date. `on_track`: has had it.
 * - `ready`: holds all that a bill or debt needs. `paid`: there is nothing left to pay.
 * - `reached`: a goal that got there. `spent`: and all of it has been used.
 */
export type State = 'open' | 'short' | 'overdue' | 'saving' | 'on_track' | 'ready' | 'paid' | 'reached' | 'spent'

export interface Standing {
  state: State
  /** Below zero, whatever its state. */
  overspent: boolean
  available: Cents
  /** What `available` is measured against, or null when there is no such amount. */
  needed: Cents | null
  /** How much more it needs now. */
  short: Cents
  due: string | null
  /** How full it is, in whole percent; 100 only when it is full. */
  level: number | null
}

function levelOf(available: Cents, needed: Cents | null): number | null {
  if (needed === null) return null
  if (available >= needed) return 100
  return Math.max(0, Math.floor((available * 100) / needed))
}

/** Where a job stands, for showing it. The amounts are those that suggestions use. */
export function jobStanding(job: Job, l: Ledger, today: string): Standing {
  const available = jobAvailable(l, job.id)
  const short = shortfall(job, l, today)
  const make = (state: State, needed: Cents | null, due: string | null): Standing => ({
    state, available, needed, short, due, overspent: available < 0, level: levelOf(available, needed),
  })

  if (job.kind === 'spending') return make('open', job.target, null)

  if (job.kind === 'bill') {
    const { nextDue: due, paidToward } = billStatus(job, l)
    const needed = job.target === null ? null : job.target - paidToward
    if (job.dueDate === null) return make('open', needed, null)
    if (due === null) return make('paid', null, null)
    if (due < today) return make('overdue', needed, due)
    if (needed === null) return make('open', null, due)
    if (available >= needed) return make('ready', needed, due)
    if (isSpread(job, due, today)) return make(short > 0 ? 'saving' : 'on_track', needed, due)
    return make('short', needed, due)
  }

  const due = job.dueDate
  if (job.kind === 'debt') {
    if (!l.accounts.some((a) => a.id === job.accountId)) return make('open', null, due)
    const owed = outstanding(job, l)
    if (owed === 0) return make('paid', 0, due)
    if (available >= owed) return make('ready', owed, due)
    return make(dated(due, short, today), owed, due)
  }

  if (job.target === null) return make('open', null, due)
  const spent = spentFrom(l, job.id)
  if (available === 0 && spent > 0 && spent >= job.target) return make('spent', job.target, due)
  // What it was spent on counts towards a goal with a date. One without asks to be filled again.
  if (available + (due === null ? 0 : spent) >= job.target) return make('reached', job.target, due)
  return make(dated(due, short, today), job.target, due)
}

function dated(due: string | null, short: Cents, today: string): State {
  if (due === null) return 'open'
  if (due < today) return 'overdue'
  return short > 0 ? 'saving' : 'on_track'
}
