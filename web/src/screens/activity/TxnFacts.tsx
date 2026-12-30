import type { ReactNode } from 'react'
import { formatDay } from '../../../../core/src/dates.js'
import type { Txn } from '../../../../core/src/types.js'
import { exact } from '../../lib/amounts.js'
import { useApp } from '../../lib/app.js'
import { txnWords } from '../../lib/txnWords.js'
import { linkTo } from '../../lib/useRoute.js'
import { Words } from '../../ui/Words.js'

const Fact = ({ name, children }: { name: string; children: ReactNode }) => (
  <div>
    <dt>{name}</dt>
    <dd>{children}</dd>
  </div>
)

/** What is known about a transaction. */
export function TxnFacts({ txn }: { txn: Txn }) {
  const { data, today } = useApp()
  const { ledger } = data
  const isTransfer = txn.transferId !== null
  const withJobs = txn.splits.filter((s) => s.jobId !== null)
  // The jobs are listed with their amounts, so naming them here too would say it twice.
  const status = txnWords(ledger, txn).filter((said, i) => isTransfer || withJobs.length === 0 || i > 0 || said.tone === 'note')
  const account = ledger.accounts.find((a) => a.id === txn.accountId)
  const nameOf = (id: string | null) => ledger.jobs.find((j) => j.id === id)?.name ?? 'No job yet'
  return (
    <dl className="facts">
      <Fact name="Date">{formatDay(txn.date, today)}</Fact>
      <Fact name="Account">{account?.name}</Fact>
      {status.length > 0 && (
        <Fact name="Status">
          {status.map((said) => (
            <Words key={said.text} said={said} />
          ))}
        </Fact>
      )}
      {withJobs.length > 0 && (
        <Fact name={isTransfer ? 'Comes out of' : withJobs.length === 1 ? 'Job' : 'Jobs'}>
          <ul>
            {(isTransfer ? withJobs : txn.splits).map((s) => (
              <li key={s.jobId ?? 'none'}>
                {s.jobId ? <a {...linkTo(`/jobs/${s.jobId}`)}>{nameOf(s.jobId)}</a> : 'No job'} {exact(Math.abs(s.amount))}
              </li>
            ))}
          </ul>
        </Fact>
      )}
      {txn.debtPortion !== 0 && (
        <Fact name={txn.debtPortion > 0 ? 'Off the old balance' : 'Added to the old balance'}>{exact(Math.abs(txn.debtPortion))}</Fact>
      )}
      {txn.description !== '' && txn.description !== txn.merchant && <Fact name={txn.importBatchId ? 'What the bank wrote' : 'Note'}>{txn.description}</Fact>}
      {!txn.counted && account && (
        <Fact name="Why it's history">
          It's from {txn.date === account.startDate ? 'the day' : 'before'} {account.name} started, so the starting balance already includes it.
        </Fact>
      )}
    </dl>
  )
}
