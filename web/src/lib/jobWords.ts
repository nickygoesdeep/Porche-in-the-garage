import { formatDay } from '../../../core/src/dates.js'
import { formatCents } from '../../../core/src/money.js'
import type { Standing } from '../../../core/src/standing.js'
import type { Job } from '../../../core/src/types.js'

/**
 * Every tone but `plain` comes with an icon beside the words.
 * - `warning`: something is wrong, such as overspent or overdue. The only red one.
 * - `soon`: not a problem yet, such as a bill that is short.
 * - `note`: something to look at that isn't wrong.
 */
export interface Words {
  text: string
  tone: 'warning' | 'soon' | 'note' | 'good' | 'plain'
}

const plain = (text: string): Words => ({ text, tone: 'plain' })
const good = (text: string): Words => ({ text, tone: 'good' })
const warning = (text: string): Words => ({ text, tone: 'warning' })
const soon = (text: string): Words => ({ text, tone: 'soon' })

/** Where a job stands, in one line that follows the amount it holds. */
export function jobWords(job: Job, s: Standing, today: string): Words {
  const { state } = s
  if (s.overspent) return warning('Overspent')
  const day = s.due && formatDay(s.due, today)
  const short = formatCents(s.short)

  if (job.kind === 'spending') return plain(job.target === null ? 'to spend' : `of ${formatCents(job.target)} a month`)

  if (job.kind === 'bill') {
    if (state === 'paid') return good('Paid')
    if (state === 'overdue') return warning(`Overdue since ${day}${s.short > 0 ? `, ${short} short` : ''}`)
    if (state === 'short') return soon(`${short} short, due ${day}`)
    if (state === 'ready') return good(`Ready for ${day}`)
    if (state === 'saving') return plain(`Needs ${short} this month, due ${day}`)
    if (state === 'on_track') return good(`On track for ${day}`)
    if (!day) return plain('No due date yet')
    return plain(`No amount yet, due ${day}`)
  }

  if (state === 'paid') return good('Paid off')
  if (state === 'ready') return good('Enough to pay it off')
  if (state === 'spent') return good('Reached and spent')
  if (state === 'reached') return good('Goal reached')
  if (s.needed === null) return plain(job.kind === 'debt' ? 'set aside' : 'saved so far')
  const of = `of ${formatCents(s.needed)}${job.kind === 'debt' ? ' owed' : ''}`
  if (state === 'overdue') return warning(`${of}, was due ${day}`)
  return plain(day ? `${of} by ${day}` : of)
}

/** A bill beside its date, on Home. */
export function billWords({ state, short }: Standing): Words {
  if (state === 'overdue') return warning(short > 0 ? `Overdue, ${formatCents(short)} short` : 'Overdue')
  if (state === 'short') return soon(`${formatCents(short)} short`)
  if (state === 'ready') return good('Ready')
  if (state === 'on_track') return good('On track')
  if (state === 'saving') return plain(`${formatCents(short)} this month`)
  return plain('No amount yet')
}
