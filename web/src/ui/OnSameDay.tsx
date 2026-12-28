import { formatDay } from '../../../core/src/dates.js'
import { sameDayBalances } from '../lib/sameDayBalances.js'
import type { Ledger } from '../../../core/src/types.js'
import { useApp } from '../lib/app.js'

/** Says, before a transfer is saved, that it counts on top of a loan or investment balance entered for the same day. */
export function OnSameDay({ after }: { after: Ledger }) {
  const { data, today } = useApp()
  return (
    <div aria-live="polite">
      {sameDayBalances(data.ledger, after).map(({ account, date, becomes }) => (
        <p key={account.id}>
          You entered a balance for {account.name} on {formatDay(date, today)}. This counts on top of it, so {becomes}.
        </p>
      ))}
    </div>
  )
}
