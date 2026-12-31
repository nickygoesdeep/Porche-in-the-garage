import type { DraftTxn } from '../../../../core/src/csv.js'
import { formatDay } from '../../../../core/src/dates.js'
import { exact, paid } from '../../lib/amounts.js'
import { useApp } from '../../lib/app.js'

/** A row from a file, not saved yet. Its words come from the bank and are only ever shown as text. `knowsWay` is false until it is known which way the money went. */
export function DraftRow({ row, knowsWay = true }: { row: DraftTxn; knowsWay?: boolean }) {
  const { today } = useApp()
  const name = row.merchant || row.description || 'No description'
  return (
    <span className="txn">
      <strong className="txn-name">{name}</strong>{' '}
      <span className="txn-about">
        {formatDay(row.date, today)}
        {row.description !== '' && row.description !== name && `, ${row.description}`}
      </span>{' '}
      <span className="txn-amount">
        <span className="amount">{knowsWay ? paid(row.amount) : exact(Math.abs(row.amount))}</span>
        {knowsWay && <span className="words plain">Money {row.amount < 0 ? 'out' : 'in'}</span>}
      </span>
    </span>
  )
}
