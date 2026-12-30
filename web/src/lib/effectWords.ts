import type { Effects } from '../../../core/src/changes.js'
import { formatDueDay } from '../../../core/src/dates.js'
import { MOST_NAME } from '../../../core/src/limits.js'
import { formatCents } from '../../../core/src/money.js'
import type { Ledger } from '../../../core/src/types.js'
import type { Words } from './jobWords.js'
import { plainText } from './plainText.js'

/** `jobId` is the job it is about. `cover` is set when it is overspent, so that covering it can be offered. */
export interface EffectLine extends Words {
  jobId: string
  cover: boolean
}

/** What a change does elsewhere: before it is made (`will`), or after (`did`). */
export function effectWords(l: Ledger, e: Effects, today: string, tense: 'will' | 'did'): EffectLine[] {
  const nameOf = (id: string) => plainText(l.jobs.find((j) => j.id === id)?.name ?? 'A job', MOST_NAME)
  const day = (date: string) => formatDueDay(date, today)
  const isDone = tense === 'did'
  return [
    ...e.overspent.map(({ jobId, by }): EffectLine => ({
      jobId, cover: true, tone: 'warning', text: `${nameOf(jobId)} ${isDone ? 'is' : 'will be'} overspent by ${formatCents(by)}.`,
    })),
    ...e.archived.map(({ jobId, holds }): EffectLine => ({
      jobId, cover: false, tone: 'warning', text: `${nameOf(jobId)} is archived, and ${isDone ? 'now holds' : 'will hold'} ${formatCents(holds)}.`,
    })),
    ...e.bills.map(({ jobId, from, to }): EffectLine => {
      const name = nameOf(jobId)
      const text =
        to === null ? (isDone ? `${name} now counts as paid.` : `${name} will count as paid.`)
        : from === null ? `${name} ${isDone ? 'is' : 'will be'} due again, on ${day(to)}.`
        : isDone ? `${name} is now next due ${day(to)}. It was ${day(from)}.`
        : `${name} will next be due ${day(to)} instead of ${day(from)}.`
      return { jobId, cover: false, tone: 'plain', text }
    }),
  ]
}
