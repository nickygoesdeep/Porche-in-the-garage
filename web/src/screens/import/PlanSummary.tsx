import type { ReactNode } from 'react'
import { formatDay } from '../../../../core/src/dates.js'
import { formatCents } from '../../../../core/src/money.js'
import type { Account } from '../../../../core/src/types.js'
import { useApp } from '../../lib/app.js'
import type { ImportPlan } from '../../lib/importPlan.js'
import { count } from '../../lib/signed.js'
import { FigureTable } from '../../ui/FigureTable.js'

interface Props {
  account: Account
  plan: ImportPlan
  refused: number
  /** Whether it is known which way the money went, and so what the balance becomes. */
  knowsWay: boolean
}

/** What importing will do: how many are new, and what that makes of the balance. */
export function PlanSummary({ account, plan, refused, knowsWay }: Props) {
  const { today } = useApp()
  const { fresh, already, typed, history, future, before, after } = plan
  const notes: ReactNode[] = [
    already.length > 0 && `${count(already.length, 'is', 'are')} already there from an earlier import.`,
    typed.length > 0 && `${count(typed.length, 'looks', 'look')} like something you added by hand.`,
    refused > 0 && `${count(refused, 'row')} couldn't be read. See the list below.`,
    history > 0 &&
      `${count(history, 'is', 'are')} from ${formatDay(account.startDate, today)} or earlier. ${account.name} started that day, so they're kept as history and change no balance and no job.`,
    future > 0 && `${count(future, 'has', 'have')} a date that hasn't come yet. Check how the dates are written.`,
  ]
  return (
    <section className="card" aria-labelledby="will-do">
      <h2 id="will-do">
        <span aria-live="polite">{fresh.length.toLocaleString('en-US')} new</span>
      </h2>
      <ul className="notes">
        {notes.map((note, i) => (note ? <li key={i}>{note}</li> : null))}
      </ul>
      {knowsWay &&
        (before === after ? (
          <p>
            The balance of {account.name} stays {formatCents(before)}.
          </p>
        ) : (
          <FigureTable title="If you import" figures={[{ label: `${account.name} balance`, now: before, after }]} />
        ))}
    </section>
  )
}
