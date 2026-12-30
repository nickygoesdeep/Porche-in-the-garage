import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { RepeatingPayment } from '../../../../core/src/review.js'
import type { Ledger } from '../../../../core/src/types.js'
import { giveJobs } from '../../../../data/writes.js'
import type { Done } from '../../lib/activityView.js'
import { useApp } from '../../lib/app.js'
import { haveJob, isPicked } from '../../lib/checkGroups.js'
import { confirmJobs, inSteps, withJobs } from '../../lib/giveJob.js'
import { count } from '../../lib/signed.js'
import { useLatestSave } from '../../lib/useLatestSave.js'
import { usePanel } from '../../lib/usePanel.js'
import { useToCheck } from '../../lib/useToCheck.js'
import { DidDo, WillDo } from '../../ui/EffectList.js'
import { SaveError } from '../../ui/Form.js'
import { OldBalanceNote } from '../../ui/OldBalanceNote.js'
import { CheckBill } from './CheckBill.js'
import { CheckMerchant } from './CheckMerchant.js'
import { CheckPair } from './CheckPair.js'

const nameOf = ({ merchant, amount, repeat }: RepeatingPayment) => `${merchant} ${amount} ${repeat}`

/** How many merchants are asked about at a time. */
const STEP = 20

/** Everything waiting to be looked at, below a title. The person answers each one, and nothing happens by itself. `onAsking` is told when a new bill's form opens or closes. */
export function ToCheck({ onAsking }: { onAsking?: (isOpen: boolean) => void }) {
  const { pairs, groups, bills, total } = useToCheck()
  const { db, data, readOnly } = useApp()
  const { ledger } = data
  const save = useLatestSave()
  /** Shared by every bill, so that one form is open at a time. */
  const panel = usePanel<string>()
  // One that is answered goes, and its form with it.
  const isAsking = bills.some((b) => nameOf(b) === panel.open)
  // Before it is painted, so that no moment has two filled buttons, or none.
  useLayoutEffect(() => onAsking?.(isAsking), [isAsking, onAsking])
  const [done, setDone] = useState<Done | null>(null)
  const [shown, setShown] = useState(STEP)
  const picked = useMemo(() => confirmJobs(ledger, groups.flatMap((g) => g.rows).filter((t) => isPicked(ledger, t))).given, [ledger, groups])
  /** Where the only purchase with a job is confirmed: in its own row, if that is shown and has no other purchase still to be given a job. */
  const ownRow = picked.length === 1 ? groups.slice(0, shown).find((g) => haveJob(g) && g.rows[0]!.id === picked[0]!.txn.id) : undefined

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
    void save.run(...inSteps(picked).map((rows) => ({ set: () => giveJobs(db, rows) }))).then((saved) => saved && answered(0, `${count(picked.length, 'transaction')} confirmed.`)(ledger))

  return (
    <>
      <DidDo done={done} />
      {total === 0 ? (
        <p className="lead">Nothing to check. Everything has a job.</p>
      ) : (
        <p className="lead">Nothing here changes until you say so.</p>
      )}
      <div ref={list} className="column">
        {pairs.length > 0 && (
          <section className="card">
            <h2>Is this one transfer?</h2>
            <p className="hint">Moves between your own accounts aren't spending, so they need no job.</p>
            <ul className="asks">
              {pairs.map((pair, i) => (
                <CheckPair key={`${pair.out.id} ${pair.in.id}`} pair={pair} onDone={(text, before) => answered(i, text)(before)} />
              ))}
            </ul>
          </section>
        )}
        {groups.length > 0 ? (
          <section className="card">
            <h2>What was it for?</h2>
            {picked.length > 0 && !ownRow ? (
              <div className="chosen">
                <p>Your "always do this" rules, or an AI, already chose a job for {count(picked.length, 'transaction')}. Look {picked.length === 1 ? 'it' : 'them'} over below first.</p>
                <OldBalanceNote given={picked} />
                <WillDo after={withJobs(ledger, picked)} />
                <SaveError save={save} />
                <button className="button outline" disabled={readOnly || save.busy} onClick={confirmPicked}>
                  {picked.length === 1 ? "That one's right" : `All ${picked.length.toLocaleString('en-US')} are right`}
                </button>
              </div>
            ) : (
              // Another device can have settled them first. Then confirming them together is refused, and the block has gone.
              <SaveError save={save} />
            )}
            <ul className="asks">
              {groups.slice(0, shown).map((group, i) => (
                <CheckMerchant
                  key={group.key}
                  group={group}
                  isOnlyPicked={group === ownRow}
                  onDone={(text, before) => answered(pairs.length + i, text)(before)}
                />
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
        ) : (
          <SaveError save={save} />
        )}
        {bills.length > 0 && (
          <section className="card">
            <h2>Is this a bill?</h2>
            <p className="hint">These look like the same payment, again and again. As a bill, you can set the money aside before it's due.</p>
            <ul className="asks">
              {bills.map((bill, i) => (
                <CheckBill
                  key={nameOf(bill)}
                  name={nameOf(bill)}
                  bill={bill}
                  panel={panel}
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
