import type { ReactNode } from 'react'
import type { Txn } from '../../../core/src/types.js'
import { useApp } from '../lib/app.js'
import { nameOf, txnWords } from '../lib/txnWords.js'
import { linkTo } from '../lib/useRoute.js'
import { KindDot } from './KindDot.js'
import { Paid } from './Paid.js'
import { Words } from './Words.js'

export const rowId = (id: string) => `txn-${id}`

/** One transaction in a list. The whole row opens it. Whatever a bank wrote is only ever shown as text. */
export function TxnRow({ txn, detail, onOpen }: { txn: Txn; detail?: ReactNode; onOpen?: () => void }) {
  const { ledger } = useApp().data
  const { href, onClick } = linkTo(`/activity/${txn.id}`)
  const [first, ...more] = txnWords(ledger, txn)
  const only = txn.transferId === null && txn.splits.length === 1 ? ledger.jobs.find((j) => j.id === txn.splits[0]!.jobId) : undefined
  return (
    <li>
      <a id={rowId(txn.id)} className="txn" href={href} onClick={(event) => (onOpen?.(), onClick(event))}>
        <strong className="txn-name">{nameOf(txn)}</strong>{' '}
        <span className="txn-about">
          <span className="txn-job">
            {only && <KindDot kind={only.kind} />}
            <Words said={first!} />
          </span>
          <span className="txn-comma">, </span>
          <span className="txn-account">{detail ?? ledger.accounts.find((a) => a.id === txn.accountId)?.name}</span>
        </span>{' '}
        {more.length > 0 && (
          <span className="txn-more">
            {more.map((said) => (
              <Words key={said.text} said={said} />
            ))}
          </span>
        )}{' '}
        {/* Last, so that the link's name ends with it. */}
        <span className="txn-amount">
          <Paid cents={txn.amount} />
        </span>
      </a>
    </li>
  )
}
