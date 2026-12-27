import { useMemo, useState } from 'react'
import { cashFlow, type MonthFlow } from '../../../../core/src/cashflow.js'
import { formatCents } from '../../../../core/src/money.js'
import type { Cents } from '../../../../core/src/types.js'
import { useApp } from '../../lib/app.js'
import { formatMonth } from '../../lib/formatMonth.js'
import { signed } from '../../lib/signed.js'

/** How many months a wide screen starts with. A phone starts with one. */
const WIDE = 6

/** Money in and out by month. Each bar is as long as its share of the largest, with its amount written beside it. */
export function CashFlow() {
  const { data, today } = useApp()
  const flows = useMemo(() => cashFlow(data.ledger), [data.ledger])
  const [all, setAll] = useState(false)
  if (flows.length === 0) return null
  const shown = all ? flows : flows.slice(0, WIDE)
  const most = Math.max(...shown.flatMap((f) => [f.moneyIn, f.moneyOut]))
  return (
    <section className="card cash-flow" aria-labelledby="cash-flow">
      <h2 id="cash-flow">Money in and out</h2>
      <ul>
        {shown.map((flow, i) => (
          <Month key={flow.month} flow={flow} most={most} today={today} extra={i > 0 && !all} />
        ))}
      </ul>
      {flows.length > 1 && (
        <button className={flows.length > WIDE ? 'button text' : 'button text phone-only'} aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show fewer months' : `Show all ${flows.length} months`}
        </button>
      )}
      <p className="hint">A refund is money in. Moves between your accounts and balance adjustments aren't counted.</p>
    </section>
  )
}

function Month({ flow, most, today, extra }: { flow: MonthFlow; most: Cents; today: string; extra: boolean }) {
  const { month, moneyIn, moneyOut, difference } = flow
  return (
    <li className={extra ? 'month wide-only' : 'month'}>
      <h3>
        {formatMonth(month, today)}
        {today.startsWith(month) && ' so far'}
      </h3>
      <dl>
        <Bar name="In" cents={moneyIn} most={most} kind="in" />
        <Bar name="Out" cents={moneyOut} most={most} kind="out" />
        <div>
          <dt>Difference</dt>
          <dd>{signed(difference)}</dd>
        </div>
      </dl>
    </li>
  )
}

const Bar = ({ name, cents, most, kind }: { name: string; cents: Cents; most: Cents; kind: 'in' | 'out' }) => (
  <div>
    <dt>{name}</dt>
    <dd>
      <span className="track">
        <span className={`bar ${kind}`} style={{ width: `${most === 0 ? 0 : (cents / most) * 100}%` }} />
      </span>
      <span className="amount">{formatCents(cents)}</span>
    </dd>
  </div>
)
