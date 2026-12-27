import { formatDay } from '../../../../core/src/dates.js'
import { accountBalance } from '../../../../core/src/ledger.js'
import { formatCents } from '../../../../core/src/money.js'
import { outstanding, spentFrom } from '../../../../core/src/shortfall.js'
import type { Job } from '../../../../core/src/types.js'
import { balanceWords } from '../../lib/accountFields.js'
import { useApp } from '../../lib/app.js'
import { REPEATS } from '../../ui/JobFormFields.js'

const UNSET = 'Not set'

/** What was entered for a job, and what it adds up to so far. */
export function JobFacts({ job }: { job: Job }) {
  const { data, today } = useApp()
  const { ledger } = data
  const target = job.target === null ? UNSET : formatCents(job.target)
  const by: [string, string] = ['By when', job.dueDate === null ? 'No date' : formatDay(job.dueDate, today)]
  const account = ledger.accounts.find((a) => a.id === job.accountId)
  const facts: [string, string][] =
    job.kind === 'bill' ? [['Amount', target], ['Repeats', REPEATS[job.repeat ?? 'once']], ...(job.dueDate === null ? [['Due', UNSET] as [string, string]] : [])]
    : job.kind === 'spending' ? [['Each month', target]]
    : job.kind === 'goal' ? [['Target', target], by, ['Used so far', formatCents(spentFrom(ledger, job.id))]]
    : [
        ...(account
          ? ([
              [account.kind === 'card' ? 'Being paid over time' : 'Left to pay', formatCents(outstanding(job, ledger))],
              ...(account.kind === 'card' ? [['Card balance', balanceWords(account.kind, accountBalance(ledger, account.id))]] : []),
              ['Interest rate', account.apr === null ? UNSET : `${account.apr}%`],
            ] as [string, string][])
          : []),
        by,
      ]
  return (
    <dl className="card facts">
      {facts.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
