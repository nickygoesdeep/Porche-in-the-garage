import { useMemo, useState } from 'react'
import { cashFlow, pairsInFlow, type MonthFlow } from '../../../../core/src/cashflow.js'
import { formatCents } from '../../../../core/src/money.js'
import type { Cents } from '../../../../core/src/types.js'
import { exact } from '../../lib/amounts.js'
import { useApp } from '../../lib/app.js'
import { formatMonth } from '../../lib/formatMonth.js'
import { count } from '../../lib/signed.js'
import { linkTo } from '../../lib/useRoute.js'
import { useToCheck } from '../../lib/useToCheck.js'
import { Icon } from '../../ui/Icon.js'

/** How many months are shown until more are asked for. */
const FIRST = 6

/**
 * Money in and out by month. Each bar is as long as its share of the largest, with its amount written beside it.
 * One column starts with this month in one line, so that the list below is on the first screen.
 */
export function CashFlow({ isWide }: { isWide: boolean }) {
  const { data, today } = useApp()
  const { ledger } = data
  const toCheck = useToCheck()
  const pairs = pairsInFlow(ledger, toCheck.pairs)
  const flows = useMemo(() => cashFlow(ledger), [ledger])
  const [open, setOpen] = useState(false)
  const [all, setAll] = useState(false)
  if (flows.length === 0) return null
  const shown = all ? flows : flows.slice(0, FIRST)
  const most = Math.max(...shown.flatMap((f) => [f.moneyIn, f.moneyOut]))
  const now = flows.find((f) => today.startsWith(f.month)) ?? { moneyIn: 0, moneyOut: 0 }
  const possible = count(pairs.length, 'possible transfer')
  const pairsNow = pairsInFlow(ledger, pairs, today.slice(0, 7)).length
  return (
    <section className={isWide ? 'card cash-flow' : 'cash-flow'} aria-labelledby="cash-flow">
      <h2 id="cash-flow" className={isWide ? undefined : 'unseen'}>
        Money in and out
      </h2>
      {!isWide && (
        <button className="flow-line" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span>
            <strong>{formatMonth(today.slice(0, 7), today)}</strong>{' '}
            <span className="hint">
              {formatCents(now.moneyIn)} in, {formatCents(now.moneyOut)} out
            </span>{' '}
            {pairs.length > 0 && (
              <span className="hint">{pairsNow > 0 ? `Counting ${count(pairsNow, 'possible transfer')}` : `Earlier months count ${possible}`}</span>
            )}
          </span>
          <Icon name={open ? 'up' : 'down'} />
        </button>
      )}
      {(isWide || open) && (
        <>
          {pairs.length > 0 && (
            <div className="possible">
              <p className="words note">
                <Icon name="note" />
                <span>
                  {possible} between your accounts {pairs.length === 1 ? 'is' : 'are'} counted here as money in and out until you say what{' '}
                  {pairs.length === 1 ? 'it is' : 'they are'}.
                </span>
              </p>
              <a {...linkTo('/activity/check')} className="button text">
                {pairs.length === 1 ? 'Check it' : 'Check them'}
              </a>
            </div>
          )}
          <ul>
            {shown.map((flow) => (
              <Month key={flow.month} flow={flow} most={most} today={today} />
            ))}
          </ul>
          {flows.length > FIRST && (
            <button className="button text" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? 'Show fewer months' : `Show all ${flows.length} months`}
            </button>
          )}
          <p className="hint">A refund is money in. Moves between your accounts and balance adjustments aren't counted.</p>
        </>
      )}
    </section>
  )
}

function Month({ flow, most, today }: { flow: MonthFlow; most: Cents; today: string }) {
  const { month, moneyIn, moneyOut, difference } = flow
  return (
    <li className="month">
      <h3>
        {formatMonth(month, today)}
        {today.startsWith(month) && ' so far'}
      </h3>
      <dl>
        <Bar name="In" cents={moneyIn} most={most} />
        <Bar name="Out" cents={moneyOut} most={most} />
        <div>
          <dt>Difference</dt>
          <dd>
            {difference > 0 && '+'}
            {exact(difference)}
          </dd>
        </div>
      </dl>
    </li>
  )
}

const Bar = ({ name, cents, most }: { name: string; cents: Cents; most: Cents }) => (
  <div>
    <dt>{name}</dt>
    <dd>
      <span className="track">
        {cents > 0 && <span className="bar" style={{ width: `${(cents / most) * 100}%` }} />}
      </span>
      <span className="amount">{exact(cents)}</span>
    </dd>
  </div>
)
