import type { ReactNode } from 'react'
import { formatDay } from '../../../../core/src/dates.js'
import { accountBalance } from '../../../../core/src/ledger.js'
import { outstanding, spentFrom } from '../../../../core/src/shortfall.js'
import type { Job } from '../../../../core/src/types.js'
import { exact } from '../../lib/amounts.js'
import { useApp } from '../../lib/app.js'
import { Balance } from '../../ui/Balance.js'
import { REPEATS } from '../../ui/JobFormFields.js'

const UNSET = 'Not set'
type Fact = [name: string, value: ReactNode]

/** What was entered for a job, and what it adds up to so far. */
export function JobFacts({ job }: { job: Job }) {
  const { data, today } = useApp()
  const { ledger } = data
  const target = job.target === null ? UNSET : exact(job.target)
  const by: Fact = ['By when', job.dueDate === null ? 'No date' : formatDay(job.dueDate, today)]
  const account = ledger.accounts.find((a) => a.id === job.accountId)
  const facts: Fact[] =
    job.kind === 'bill' ? [['Amount', target], ['Repeats', REPEATS[job.repeat ?? 'once']], ...(job.dueDate === null ? [['Due', UNSET] as Fact] : [])]
    : job.kind === 'spending' ? [['Each month', target]]
    : job.kind === 'goal' ? [['Target', target], by, ['Used so far', exact(spentFrom(ledger, job.id))]]
    : [
        ...(account
          ? ([
              [account.kind === 'card' ? 'Being paid over time' : 'Left to pay', exact(outstanding(job, ledger))],
              ...(account.kind === 'card' ? [['Card balance', <Balance kind={account.kind} balance={accountBalance(ledger, account.id)} />]] : []),
              ['Interest rate', account.apr === null ? UNSET : `${account.apr}%`],
            ] as Fact[])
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
