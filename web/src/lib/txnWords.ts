import { needsJob } from '../../../core/src/activity.js'
import { isTracked } from '../../../core/src/ledger.js'
import type { Ledger, Txn } from '../../../core/src/types.js'
import type { Words } from './jobWords.js'

const plain = (text: string): Words => ({ text, tone: 'plain' })

/** The other row of a transfer. */
export const otherHalf = (l: Ledger, t: Txn): Txn | undefined =>
  t.transferId === null ? undefined : l.txns.find((o) => o.transferId === t.transferId && o.id !== t.id)

/** Who it was with, or the best there is to call it. */
export const nameOf = (t: Txn): string => t.merchant || t.description || 'No description'

/** What became of a row: its jobs, or why it has none, and whether anyone has looked at it. */
export function txnWords(l: Ledger, t: Txn): Words[] {
  const accountName = (id: string | undefined) => l.accounts.find((a) => a.id === id)?.name ?? 'another account'
  if (t.transferId !== null) return [plain(`Transfer ${t.amount < 0 ? 'to' : 'from'} ${accountName(otherHalf(l, t)?.accountId)}`)]
  if (t.adjustment) return [plain('Balance adjustment')]
  if (l.accounts.some((a) => a.id === t.accountId && isTracked(a.kind))) return [plain('Net worth only')]
  if (!t.counted) return [plain('History')]
  const names = t.splits.flatMap((s) => (s.jobId === null ? [] : (l.jobs.find((j) => j.id === s.jobId)?.name ?? 'A removed job')))
  if (needsJob(l, t)) return [{ text: names.length > 0 ? 'Part needs a job' : 'Needs a job', tone: 'note' }]
  const jobs = names.length === 0 ? 'No job yet' : names.length === 1 ? names[0]! : `Split: ${names.join(', ')}`
  return [plain(jobs), ...(t.confirmed ? [] : [{ text: 'Not checked yet', tone: 'soon' } as const])]
}
