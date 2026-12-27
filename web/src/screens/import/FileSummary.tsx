import type { ReactNode } from 'react'
import type { DraftTxn } from '../../../../core/src/csv.js'
import { formatDay } from '../../../../core/src/dates.js'
import type { Totals } from '../../../../core/src/importRows.js'
import { formatCents } from '../../../../core/src/money.js'
import { useApp } from '../../lib/app.js'
import { count } from '../../lib/signed.js'
import { DraftRow } from './DraftRow.js'

/** How many rows are shown as a sample. */
const SAMPLE = 5

interface Props {
  rows: DraftTxn[]
  totals: Totals
  /** Whether it is known which way the money went. Until the person says, nothing here may. */
  knowsWay: boolean
  children: ReactNode
}

/** What the file says as it is being read: how much, from when to when, and its first rows. */
export function FileSummary({ rows, totals, knowsWay, children }: Props) {
  const { today } = useApp()
  return (
    <section className="card" aria-labelledby="in-file">
      <h2 id="in-file">Does this look right?</h2>
      <dl className="facts">
        <div>
          <dt>In this file</dt>
          <dd>{count(totals.count, 'transaction')}</dd>
        </div>
        <div>
          <dt>Dates</dt>
          <dd>{totals.first === totals.last ? formatDay(totals.first, today) : `${formatDay(totals.first, today)} to ${formatDay(totals.last, today)}`}</dd>
        </div>
        {knowsWay ? (
          <>
            <div>
              <dt>Money in</dt>
              <dd>{formatCents(totals.moneyIn)}</dd>
            </div>
            <div>
              <dt>Money out</dt>
              <dd>{formatCents(totals.moneyOut)}</dd>
            </div>
          </>
        ) : (
          <div>
            <dt>Total</dt>
            <dd>{formatCents(totals.moneyIn + totals.moneyOut)}</dd>
          </div>
        )}
      </dl>
      <h3>{rows.length > SAMPLE ? `The first ${SAMPLE}` : 'All of them'}</h3>
      <ul className="txns">
        {rows.slice(0, SAMPLE).map((row) => (
          <li key={row.fingerprint}>
            <DraftRow row={row} knowsWay={knowsWay} />
          </li>
        ))}
      </ul>
      {children}
    </section>
  )
}
