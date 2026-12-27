import { useState } from 'react'
import { needsJob } from '../../../../core/src/activity.js'
import { formatDay } from '../../../../core/src/dates.js'
import { ruleFor } from '../../../../core/src/review.js'
import type { Ledger } from '../../../../core/src/types.js'
import { setRule } from '../../../../data/rules.js'
import { giveJobs } from '../../../../data/writes.js'
import { NO_JOB } from '../../lib/activityList.js'
import { useApp } from '../../lib/app.js'
import type { CheckGroup } from '../../lib/checkGroups.js'
import { asTheyAre, giveJob, withJobs } from '../../lib/giveJob.js'
import { count, signed } from '../../lib/signed.js'
import { nameOf } from '../../lib/txnWords.js'
import { useSave } from '../../lib/useSave.js'
import type { Step } from '../../lib/useWriter.js'
import { linkTo } from '../../lib/useRoute.js'
import { WillDo } from '../../ui/EffectList.js'
import { CheckField } from '../../ui/fields.js'
import { SaveError } from '../../ui/Form.js'
import { JobSelect } from '../../ui/JobSelect.js'
import { TxnRow } from '../../ui/TxnRow.js'

interface Props {
  group: CheckGroup
  onDone: (text: string, before: Ledger) => void
}

/** Rows from one merchant, to give one job. A job a rule chose is filled in already. */
export function CheckMerchant({ group, onDone }: Props) {
  const { db, data, today, readOnly } = useApp()
  const { ledger, rules } = data
  const { rows, merchant, total, isSplit } = group
  const save = useSave()
  const [typed, setTyped] = useState<string | null>(null)
  const [always, setAlways] = useState(false)
  const [tried, setTried] = useState(false)
  const [open, setOpen] = useState(false)
  const newest = rows[0]!
  const isOut = newest.amount < 0
  const choice = typed ?? (group.jobId === undefined ? '' : (group.jobId ?? NO_JOB))
  const isUnfinished = isSplit && needsJob(ledger, newest)
  const canRule = isOut && merchant !== '' && !isSplit && choice !== '' && ruleFor(rules, merchant)?.jobId !== choice
  const given = () => (isSplit ? asTheyAre(rows) : giveJob(ledger, rows, choice === NO_JOB ? null : choice))
  const isOnCard = ledger.accounts.some((a) => a.id === newest.accountId && a.kind === 'card')

  function submit() {
    setTried(true)
    if (!isSplit && choice === '') return
    const rowsNow = given()
    const steps: Step[] = [{ set: () => giveJobs(db, rowsNow) }]
    if (canRule && always) steps.push({ set: () => setRule(db, { merchant, jobId: choice }) })
    void save.run(...steps).then((saved) => saved && onDone(`${nameOf(newest)}: saved.`, ledger))
  }

  const when = formatDay(newest.date, today)
  return (
    <li className="card">
      <div className="row">
        <h3 data-question tabIndex={-1}>
          {nameOf(newest)}
        </h3>
        <span className="amount">{signed(total)}</span>
      </div>
      <p className="hint">
        {rows.length === 1 ? when : `${count(rows.length, isOut ? 'purchase' : 'payment in', isOut ? 'purchases' : 'payments in')}, the last on ${when}`}
      </p>
      {isSplit ? (
        <p>{isUnfinished ? 'Part of it has no job.' : 'It is split between jobs.'}</p>
      ) : (
        <JobSelect
          label={isOut ? 'Job' : 'Does it go straight to a job?'}
          value={choice}
          onChange={setTyped}
          mustChoose={isOut}
          error={tried && choice === '' ? 'Choose a job.' : undefined}
        />
      )}
      {!isOut && isOnCard && (
        <p className="hint">Did you pay this from another account? Then open {rows.length === 1 ? 'it' : 'each one'} and say it's a move between your accounts.</p>
      )}
      {canRule && <CheckField label={`Always do this for ${merchant}`} checked={always} onChange={setAlways} />}
      {typed !== null && <WillDo after={withJobs(ledger, given())} />}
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
