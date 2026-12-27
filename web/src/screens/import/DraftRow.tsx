import type { DraftTxn } from '../../../../core/src/csv.js'
import { formatDay } from '../../../../core/src/dates.js'
import { useApp } from '../../lib/app.js'
import { signed } from '../../lib/signed.js'

/** A row from a file, not saved yet. Its words come from the bank and are only ever shown as text. */
export function DraftRow({ row }: { row: DraftTxn }) {
  const { today } = useApp()
  const name = row.merchant || row.description || 'No description'
  return (
    <span className="txn">
      <span>
        <strong>{name}</strong>
        <span className="hint">
          {formatDay(row.date, today)}
          {row.description !== '' && row.description !== name && `, ${row.description}`}
        </span>
      </span>
      <span className="txn-end">
        <span className="amount">{signed(row.amount)}</span>
        <span className="words plain">Money {row.amount < 0 ? 'out' : 'in'}</span>
      </span>
    </span>
  )
}
