import type { ReactNode } from 'react'
import type { Txn } from '../../../core/src/types.js'
import { useApp } from '../lib/app.js'
import { signed } from '../lib/signed.js'
import { nameOf, txnWords } from '../lib/txnWords.js'
import { linkTo } from '../lib/useRoute.js'
import { Words } from './Words.js'

export const rowId = (id: string) => `txn-${id}`

/** One transaction in a list. The whole row opens it. Whatever a bank wrote is only ever shown as text. */
export function TxnRow({ txn, detail, onOpen }: { txn: Txn; detail?: ReactNode; onOpen?: () => void }) {
  const { ledger } = useApp().data
  const { href, onClick } = linkTo(`/activity/${txn.id}`)
  return (
    <li>
      <a id={rowId(txn.id)} className="txn" href={href} onClick={(event) => (onOpen?.(), onClick(event))}>
        <span>
          <strong>{nameOf(txn)}</strong>
          <span className="hint">{detail ?? ledger.accounts.find((a) => a.id === txn.accountId)?.name}</span>
        </span>
        <span className="txn-end">
          <span className="amount">{signed(txn.amount)}</span>
          {txnWords(ledger, txn).map((said) => (
            <Words key={said.text} said={said} />
          ))}
        </span>
      </a>
    </li>
  )
}
