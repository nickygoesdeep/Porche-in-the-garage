import { useEffect, useMemo, useRef, useState } from 'react'
import type { Ledger } from '../../../core/src/types.js'
import { giveJobs } from '../../../data/writes.js'
import type { Done } from '../lib/activityView.js'
import { useApp } from '../lib/app.js'
import { isPicked } from '../lib/checkGroups.js'
import { confirmJobs, withJobs } from '../lib/giveJob.js'
import { count } from '../lib/signed.js'
import { useSave } from '../lib/useSave.js'
import { useToCheck } from '../lib/useToCheck.js'
import { BackLink } from '../ui/BackLink.js'
import { DidDo, WillDo } from '../ui/EffectList.js'
import { SaveError } from '../ui/Form.js'
import { OldBalanceNote } from '../ui/OldBalanceNote.js'
import { Title } from '../ui/Title.js'
import { CheckBill } from './check/CheckBill.js'
import { CheckMerchant } from './check/CheckMerchant.js'
import { CheckPair } from './check/CheckPair.js'

/** How many merchants are asked about at a time. */
const STEP = 20

/** Everything waiting to be looked at. The person answers each one, and nothing happens by itself. */
export function Check() {
  const { pairs, groups, bills, total } = useToCheck()
  const { db, data, readOnly } = useApp()
  const { ledger } = data
  const save = useSave()
  const [done, setDone] = useState<Done | null>(null)
  const [shown, setShown] = useState(STEP)
  const picked = useMemo(() => confirmJobs(ledger, groups.flatMap((g) => g.rows).filter((t) => isPicked(ledger, t))).given, [ledger, groups])

  // Whatever was answered has gone, so focus goes to what now stands in its place.
  const list = useRef<HTMLDivElement>(null)
  const place = useRef<number | null>(null)
  useEffect(() => {
    if (place.current === null) return
    const cards = list.current?.querySelectorAll<HTMLElement>('[data-question]') ?? []
    const next = cards[Math.min(place.current, cards.length - 1)] ?? document.querySelector('h1')
    place.current = null
    next?.focus()
  }, [done])

  const answered = (at: number, text: string) => (before: Ledger) => {
    place.current = at
    setDone({ text, before })
  }
  const confirmPicked = () =>
    void save.run({ set: () => giveJobs(db, picked) }).then((saved) => saved && answered(0, `${count(picked.length, 'transaction')} confirmed.`)(ledger))

  return (
    <>
      <BackLink to="/activity">Activity</BackLink>
      <Title>Things to check</Title>
      <DidDo done={done} />
      {total === 0 ? (
        <p className="lead">Nothing to check. Everything has a job.</p>
      ) : (
        <p className="lead">Nothing here changes until you say so.</p>
      )}
      <div ref={list} className="questions">
        {pairs.length > 0 && (
          <section>
            <h2>Is this one transfer?</h2>
            <p className="hint">Moves between your own accounts aren't spending, so they need no job.</p>
            <ul className="cards">
              {pairs.map((pair, i) => (
                <CheckPair key={`${pair.out.id} ${pair.in.id}`} pair={pair} onDone={(text, before) => answered(i, text)(before)} />
              ))}
            </ul>
          </section>
        )}
        {groups.length > 0 && (
          <section>
            <h2>What was it for?</h2>
            {picked.length > 0 && (
              <div className="card">
                <p>Your "always do this" rules, or your assistant, already chose a job for {count(picked.length, 'transaction')}. Look them over below first.</p>
                <OldBalanceNote given={picked} />
                <WillDo after={withJobs(ledger, picked)} />
                <SaveError save={save} />
                <button className="button outline" disabled={readOnly || save.busy} onClick={confirmPicked}>
                  {picked.length === 1 ? "That one's right" : `All ${picked.length.toLocaleString('en-US')} are right`}
                </button>
              </div>
            )}
            <ul className="cards">
              {groups.slice(0, shown).map((group, i) => (
                <CheckMerchant key={group.key} group={group} onDone={(text, before) => answered(pairs.length + i, text)(before)} />
              ))}
            </ul>
            {groups.length > shown && (
              <>
                <p className="hint">
                  Showing {shown} of {count(groups.length, 'group')}.
                </p>
                <button className="button outline" onClick={() => setShown(shown + STEP)}>
                  Show more
                </button>
              </>
            )}
          </section>
        )}
        {bills.length > 0 && (
          <section>
            <h2>Is this a bill?</h2>
            <p className="hint">These look like the same payment, again and again. As a bill, you can set the money aside before it's due.</p>
            <ul className="cards">
              {bills.map((bill, i) => (
                <CheckBill
                  key={`${bill.merchant} ${bill.amount} ${bill.repeat}`}
                  bill={bill}
                  onDone={(text, before) => answered(pairs.length + Math.min(shown, groups.length) + i, text)(before)}
                />
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  )
}
