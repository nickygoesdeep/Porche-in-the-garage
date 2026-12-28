import type { ReactNode } from 'react'
import { neighboursOf, reviewDateOf, reviewedIn, type Checkin } from '../../../../core/src/checkin.js'
import { formatDay } from '../../../../core/src/dates.js'
import { formatCents } from '../../../../core/src/money.js'
import { judgedPeriod, promiseProgress, promiseTitle, type Promise_ } from '../../../../core/src/promises.js'
import { useApp } from '../../lib/app.js'
import { promiseWords, settledWords } from '../../lib/promiseWords.js'
import { longDay, useCheckinDue } from '../../lib/useCheckinDue.js'
import { usePanel } from '../../lib/usePanel.js'
import { linkTo } from '../../lib/useRoute.js'
import { CheckinDay } from '../../ui/CheckinDay.js'
import { CheckinReminder } from '../../ui/CheckinReminder.js'
import { Panel } from '../../ui/Panel.js'
import { Title } from '../../ui/Title.js'
import { Words } from '../../ui/Words.js'
import { CheckinTop } from './CheckinTop.js'

interface Props {
  checkin: Checkin
  isMine: boolean
  notice: ReactNode
  /** Starts the next one, or null while that isn't due. */
  onNext: (() => void) | null
}

/** How the check-in ended, from what was saved, whichever device finished it. */
export function CheckinDone({ checkin, isMine, notice, onNext }: Props) {
  const { data, today } = useApp()
  const { ledger, promises, checkins } = data
  const { dueDate } = useCheckinDue()
  const panel = usePanel<'day'>()
  const ended = promises.find((p) => reviewedIn(p, checkins)?.id === checkin.id)
  const open = promises.find((p) => p.result === 'open')
  const left = checkin.unassignedAtFinish ?? 0
  const { line, more } = ended ? settledWords(ended, ledger, { on: checkin.finishedOn!, at: checkin.finishedAt! }, neighboursOf(ended, promises, checkins)) : {}
  return (
    <>
      <CheckinTop notice={notice} />
      <Title>Your check-in is done</Title>
      {onNext && (
        <section className="card next-ready" aria-label="A new check-in">
          <h2>Your next check-in is ready</h2>
          <button type="button" className="button" onClick={onNext}>
            Start it
          </button>
        </section>
      )}
      {!isMine && !onNext && <p className="lead">It was finished on another device.</p>}
      <div className="done-cards">
        {ended && line && (
          <section className="card promise-end" aria-label="Last week's promise">
            <p className="hint">Last week's promise</p>
            <h2>{promiseTitle(ended, ledger)}</h2>
            <Words said={line} />
            {more && <p>{more}</p>}
          </section>
        )}
        {open ? <ThisWeek promise={open} isNew={open.madeOn === checkin.finishedOn} /> : <p className="card">No promise this week.</p>}
        <div className="card">
          <p>
            {left > 0 && `${formatCents(left)} was left with no job. It will wait for you on Home.`}
            {left === 0 && 'No money was left without a job.'}
            {left < 0 && `Your jobs were given ${formatCents(-left)} more than you had. You can sort that out from Home.`}
          </p>
        </div>
        <section className="card" aria-label="Next check-in">
          <div className="row">
            <span>Next check-in</span>
            <strong>{onNext ? 'Ready now' : longDay(dueDate, today)}</strong>
          </div>
          <CheckinReminder />
          <div className="actions">
            <button {...panel.opener('day')} className="button text">
              Change the day
            </button>
          </div>
          {panel.open === 'day' && (
            <Panel title="Change your check-in day">
              <CheckinDay />
            </Panel>
          )}
        </section>
      </div>
      <div className="actions step-actions">
        <a {...linkTo('/')} className={onNext ? 'button outline' : 'button'}>
          Back to Home
        </a>
      </div>
    </>
  )
}

/** The promise now running: a new one, or one carried over because it was too young to look at. */
function ThisWeek({ promise, isNew }: { promise: Promise_; isNew: boolean }) {
  const { data, today } = useApp()
  const { ledger, profile, promises, checkins } = data
  const review = reviewDateOf(promise, profile?.checkinDay ?? 0, checkins, today)
  return (
    <section className="card promise-end" aria-label="This week's promise">
      <p className="hint">{isNew ? "This week's promise" : 'Your promise carries on'}</p>
      <h2>{promiseTitle(promise, ledger)}</h2>
      {promise.payTold !== null && (
        <p>
          Pay {formatCents(promise.payTold)} by {formatDay(judgedPeriod(promise, review).to, today)}, at your bank.
        </p>
      )}
      {!isNew && <Words said={promiseWords(promise, promiseProgress(promise, ledger, review, false, neighboursOf(promise, promises, checkins).before))} />}
      <p className="hint">We'll look at how it went on {longDay(review, today)}.</p>
    </section>
  )
}
