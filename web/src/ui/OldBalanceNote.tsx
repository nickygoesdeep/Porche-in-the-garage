import { formatCents } from '../../../core/src/money.js'
import type { GivenJobs } from '../../../data/writes.js'
import { useApp } from '../lib/app.js'
import { oldBalanceParts } from '../lib/giveJob.js'

/** Says what of the money back being saved goes to no job, because it comes off a card's old balance. */
export function OldBalanceNote({ given }: { given: GivenJobs[] }) {
  const { ledger } = useApp().data
  return oldBalanceParts(given).map(({ accountId, amount }) => (
    <p key={accountId} className="hint">
      {formatCents(amount)} of it comes off the old balance on {ledger.accounts.find((a) => a.id === accountId)?.name}, so it goes to no job.
    </p>
  ))
}
