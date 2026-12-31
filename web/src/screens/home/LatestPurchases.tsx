import { useId, useMemo } from 'react'
import { formatDay } from '../../../../core/src/dates.js'
import type { Ledger, Txn } from '../../../../core/src/types.js'
import { useApp } from '../../lib/app.js'
import { latestPurchases } from '../../lib/latestPurchases.js'
import { nameOf, txnWords } from '../../lib/txnWords.js'
import { linkTo } from '../../lib/useRoute.js'
import { KindDot } from '../../ui/KindDot.js'
import { Paid } from '../../ui/Paid.js'
import { Words } from '../../ui/Words.js'

/** What was bought last, beside the jobs on a desktop. Nothing before there is any. */
export function LatestPurchases() {
  const { data, today } = useApp()
  const { ledger } = data
  const id = useId()
  // Kept between renders, since it goes through every row there is.
  const latest = useMemo(() => latestPurchases(ledger), [ledger])
  if (latest.length === 0) return null
  return (
    <section className="card listed" aria-labelledby={id}>
      <div className="list-head">
        <h2 id={id}>Latest purchases</h2>
        <a {...linkTo('/activity')} className="button text" aria-label="See all purchases">
          See all
        </a>
      </div>
      <ul className="latest">
        {latest.map((txn) => (
          <LatestRow key={txn.id} txn={txn} ledger={ledger} today={today} />
        ))}
      </ul>
    </section>
  )
}

function LatestRow({ txn, ledger, today }: { txn: Txn; ledger: Ledger; today: string }) {
  const kind = kindOf(ledger, txn)
  const status = txnWords(ledger, txn)[0]!
  const isPlain = status.tone === 'plain'
  const day = formatDay(txn.date, today)
  return (
    <li>
      <a {...linkTo(`/activity/${txn.id}`)}>
        <span className="latest-what">
          {/* Without one its room stays empty, so that the names line up. */}
          {kind ? <KindDot kind={kind} /> : <i className="dot" aria-hidden="true" />}
          <span>
            <span>{nameOf(txn)}</span> <span className="hint">{isPlain ? `${day}, ${status.text}` : day}</span> {!isPlain && <Words said={status} />}
          </span>
        </span>{' '}
        <span className="latest-paid">
          <Paid cents={txn.amount} />
        </span>
      </a>
    </li>
  )
}

/** The kind of the one job it came from, if it was only one. */
function kindOf(l: Ledger, t: Txn) {
  const ids = new Set(t.splits.flatMap((s) => s.jobId ?? []))
  return ids.size === 1 ? l.jobs.find((j) => ids.has(j.id))?.kind : undefined
}
