import { useMemo, useState, type ReactNode } from 'react'
import { neighboursOf, placeIn, STEP_ORDER, steps, type StepName } from '../../../../core/src/checkin.js'
import { settlement } from '../../../../core/src/promises.js'
import type { PromiseIdea } from '../../../../core/src/suggestPromise.js'
import type { Cents } from '../../../../core/src/types.js'
import { confirmSettlement } from '../../../../data/checkins.js'
import { finishCheckin, type FinishCheckin } from '../../../../data/writes.js'
import { useApp } from '../../lib/app.js'
import { draftFrom, noDraft } from '../../lib/promiseDraft.js'
import { useCheckinPlace } from '../../lib/useCheckinPlace.js'
import { useSave } from '../../lib/useSave.js'
import { useTitleFocus } from '../../lib/useTitleFocus.js'
import { useToCheck } from '../../lib/useToCheck.js'
import { AssignStep } from './AssignStep.js'
import { CatchUpStep } from './CatchUpStep.js'
import { CheckinTop } from './CheckinTop.js'
import { ConfirmStep } from './ConfirmStep.js'
import { CoverStep } from './CoverStep.js'
import { PromiseStep } from './PromiseStep.js'
import { ReviewStep } from './ReviewStep.js'
import type { Nav } from './StepActions.js'

/** These depend on the open promise, not on work to do, so one that has gone is never kept on screen. */
const OF_PROMISES: readonly StepName[] = ['review_promise', 'make_promise']

interface Props {
  dueDate: string
  notice: ReactNode
  /** The balances the person said match their bank, by account. Kept by the app, since adding what's new can take them elsewhere. */
  matched: Record<string, Cents>
  onMatched: (matched: Record<string, Cents>) => void
  onFinished: () => void
}

/** One screen for each step that has something to do. Finishing saves the promises and the check-in together. */
export function CheckinSteps({ dueDate, notice, matched, onMatched, onFinished }: Props) {
  const { db, data, today } = useApp()
  const { ledger, promises, checkins } = data
  const open = promises.find((p) => p.result === 'open') ?? null
  const before = open && neighboursOf(open, promises, checkins).before
  const place = useCheckinPlace(dueDate, checkins.find((c) => c.dueDate === dueDate))
  const save = useSave()
  const [draft, setDraft] = useState(noDraft)
  // A step visited here stays, even with nothing left to do in it, so that nothing goes from under the person.
  const [visited, setVisited] = useState<StepName[]>([])

  const { total } = useToCheck()
  const needed = useMemo(() => steps(ledger, open, today, total).map((s) => s.name), [ledger, open, today, total])
  const shown = STEP_ORDER.filter((n) => needed.includes(n) || (visited.includes(n) && !OF_PROMISES.includes(n)))
  const at = placeIn(place.step, shown)
  if (!visited.includes(at)) setVisited([...visited, at])
  useTitleFocus(at)

  const index = shown.indexOf(at)
  const isLast = index === shown.length - 1
  const settled = needed.includes('review_promise') && open ? settlement(open, ledger, today, place.said, before) : null

  function finish(next: FinishCheckin['next']) {
    // Only the person knows how this one went, and they haven't said.
    if (needed.includes('review_promise') && !settled) return place.setStep('review_promise')
    const write = async (key: string) => {
      // What is recorded for good has to be true now, whatever was entered on another device since this was loaded.
      const ended = settled && { promiseId: open!.id, ...(await confirmSettlement(db, open!, today, place.said, settled, before)) }
      await finishCheckin(db, { dueDate, finishedOn: today, settled: ended, next, key })
      // Before the load that shows it is finished, so that this never looks like another device's.
      onFinished()
    }
    void save.run(settled ? { recheck: write } : write).then((saved) => saved && onFinished())
  }

  const nav: Nav = {
    isLast,
    save,
    onNext: () => (isLast ? finish(null) : place.setStep(shown[index + 1]!)),
    onBack: index === 0 ? null : () => place.setStep(shown[index - 1]!),
  }
  const promiseThis = (idea: PromiseIdea) => {
    setDraft(draftFrom(idea))
    nav.onNext()
  }

  return (
    <>
      <CheckinTop step={index + 1} of={shown.length} notice={notice} />
      {place.step === 'make_promise' && at !== 'make_promise' && at !== 'review_promise' && (
        <p className="lead">There is already a promise for this week, so there is none to make.</p>
      )}
      {at === 'catch_up' && <CatchUpStep nav={nav} matched={matched} onMatched={onMatched} onLeave={() => place.setStep('catch_up')} />}
      {at === 'confirm' && <ConfirmStep nav={nav} />}
      {at === 'cover' && <CoverStep nav={nav} />}
      {at === 'assign' && <AssignStep nav={nav} />}
      {at === 'review_promise' && open && (
        <ReviewStep nav={nav} promise={open} settled={settled} before={before} said={place.said} onSaid={place.setAnswer} onPromise={promiseThis} />
      )}
      {at === 'make_promise' && (
        <PromiseStep nav={nav} last={open} before={before} settled={settled} draft={draft} onDraft={setDraft} onFinish={finish} />
      )}
    </>
  )
}
