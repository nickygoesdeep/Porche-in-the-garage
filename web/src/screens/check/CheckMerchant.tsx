import { useState } from 'react'
import { needsJob } from '../../../../core/src/activity.js'
import { NO_JOB } from '../../../../core/src/activityList.js'
import { formatDay } from '../../../../core/src/dates.js'
import { ruleFor } from '../../../../core/src/review.js'
import type { Ledger } from '../../../../core/src/types.js'
import { setRule } from '../../../../data/rules.js'
import { giveJobs } from '../../../../data/writes.js'
import { useApp } from '../../lib/app.js'
import type { CheckGroup } from '../../lib/checkGroups.js'
import { confirmJobs, giveJob, inSteps, withJobs } from '../../lib/giveJob.js'
import { CHOOSE_JOB, jobStillThere } from '../../lib/txnFields.js'
import { count } from '../../lib/signed.js'
import { nameOf } from '../../lib/txnWords.js'
import { useLatestSave } from '../../lib/useLatestSave.js'
import type { Step } from '../../lib/useWriter.js'
import { linkTo } from '../../lib/useRoute.js'
import { WillDo } from '../../ui/EffectList.js'
import { CheckField } from '../../ui/fields.js'
import { SaveError } from '../../ui/Form.js'
import { JobSelect } from '../../ui/JobSelect.js'
import { OldBalanceNote } from '../../ui/OldBalanceNote.js'
import { Paid } from '../../ui/Paid.js'
import { TxnRow } from '../../ui/TxnRow.js'

interface Props {
  group: CheckGroup
  /** The only purchase with a job already chosen, confirmed here. Otherwise what confirming does is said above the list. */
  isOnlyPicked: boolean
  onDone: (text: string, before: Ledger) => void
}

/** Rows from one merchant, to give one job. A job a rule chose is filled in already. */
export function CheckMerchant({ group, isOnlyPicked, onDone }: Props) {
  const { db, data, today, readOnly } = useApp()
  const { ledger, rules } = data
  const { rows, bankName, total, isSplit } = group
  const save = useLatestSave()
  const [typed, setTyped] = useState<string | null>(null)
  const [always, setAlways] = useState(false)
  const [tried, setTried] = useState(false)
  const [open, setOpen] = useState(false)
  const newest = rows[0]!
  const isOut = newest.amount < 0
  const oldRule = bankName ? ruleFor(rules, bankName) : undefined
  // Rules are for purchases. Money in may be a refund, so the rule's job is offered first and nothing is filled in.
  const offered = isOut || group.jobId !== null ? undefined : ledger.jobs.find((j) => j.id === oldRule?.jobId && !j.archived)
  const choice = jobStillThere(ledger, typed ?? (group.jobId === undefined || offered ? '' : (group.jobId ?? NO_JOB)))
  const asItIs = isSplit ? confirmJobs(ledger, rows) : null
  const isOutdated = asItIs !== null && asItIs.toOpen.length > 0
  const isUnfinished = isOutdated || (isSplit && needsJob(ledger, newest))
  const canRule = isOut && bankName && !isSplit && choice !== '' && oldRule?.jobId !== choice
  const given = asItIs ? asItIs.given : choice === '' ? [] : giveJob(ledger, rows, choice === NO_JOB ? null : choice)
  const isOnCard = ledger.accounts.some((a) => a.id === newest.accountId && a.kind === 'card')

  function submit() {
    setTried(true)
    if (!isSplit && choice === '') return
    const steps: Step[] = inSteps(given).map((part) => ({ set: () => giveJobs(db, part) }))
    if (canRule && always) steps.push({ set: () => setRule(db, { merchant: bankName, jobId: choice }) })
    void save.run(...steps).then((saved) => saved && onDone(`${nameOf(newest)}: saved.`, ledger))
  }

  const when = formatDay(newest.date, today)
  return (
    <li>
      <div className="row">
        <h3 data-question tabIndex={-1}>
          {nameOf(newest)}
        </h3>
        <Paid cents={total} />
      </div>
      <p className="hint">
        {rows.length === 1 ? when : `${count(rows.length, isOut ? 'purchase' : 'payment in', isOut ? 'purchases' : 'payments in')}, the last on ${when}`}
      </p>
      {isSplit ? (
        <p>
          {isOutdated ? "It is split between jobs, but part of it comes off the card's old balance now. Open it to put that right."
            : isUnfinished ? 'Part of it has no job.'
            : 'It is split between jobs.'}
        </p>
      ) : (
        <JobSelect
          label={isOut ? 'Job' : 'Does it go straight to a job?'}
          value={choice}
          onChange={setTyped}
          mustChoose={isOut}
          error={tried && choice === '' ? (isOut ? 'Choose a job.' : CHOOSE_JOB) : undefined}
          first={offered}
        />
      )}
      {offered && typed === null && (
        <p className="hint">
          Your rule puts {bankName} in {offered.name}. Choose it here if this is money back.
        </p>
      )}
      <OldBalanceNote given={given} />
      {!isOut && isOnCard && (
        <p className="hint">Did you pay this from another account? Then open {rows.length === 1 ? 'it' : 'each one'} and say it's a move between your accounts.</p>
      )}
      {canRule && <CheckField label={`Always do this for ${bankName}`} checked={always} onChange={setAlways} />}
      {(typed !== null || isOnlyPicked) && <WillDo after={withJobs(ledger, given)} />}
      <SaveError save={save} />
      <div className="actions">
        {!isUnfinished && (
          <button className="button outline" disabled={readOnly || save.busy} onClick={submit}>
            {isSplit || (typed === null && choice !== '') ? "That's right" : 'Save'}
          </button>
        )}
        {rows.length === 1 ? (
          <a {...linkTo(`/activity/${newest.id}`)} className="button text">
            Open it
          </a>
        ) : (
          <button className="button text" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Hide them' : 'Show each one'}
          </button>
        )}
      </div>
      {open && (
        <ul className="txns">
          {rows.map((t) => (
            <TxnRow key={t.id} txn={t} detail={formatDay(t.date, today)} />
          ))}
        </ul>
      )}
    </li>
  )
}
