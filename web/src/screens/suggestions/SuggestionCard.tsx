import type { ReactNode } from 'react'
import type { Change } from '../../../../core/src/aiSuggestions.js'
import type { Double } from '../../../../core/src/doubles.js'
import { placeOf } from '../../../../core/src/activity.js'
import { useApp } from '../../lib/app.js'
import { agentName, plainText } from '../../lib/plainText.js'
import { count } from '../../lib/signed.js'
import { answered, type Around, type Item, type Look, type Part } from '../../lib/suggestionGroups.js'
import { changeWords, doubleWords, headline, inLine, isAllShown, movedFigures, suggestionWords } from '../../lib/suggestionWords.js'
import type { Approving } from '../../lib/useApprove.js'
import type { PanelState } from '../../lib/usePanel.js'
import { WillDo } from '../../ui/EffectList.js'
import { Facts } from '../../ui/Facts.js'
import { RadioField } from '../../ui/fields.js'
import { FigureTable } from '../../ui/FigureTable.js'
import { Icon } from '../../ui/Icon.js'
import { Words } from '../../ui/Words.js'
import { EditSuggestion } from './EditSuggestion.js'
import type { Decide } from './Group.js'

interface Props {
  item: Item
  /** Null when this version of the app can't read it. */
  look: Look | null
  today: string
  ctx: Around
  approving: Approving
  panel: PanelState<string>
  /** This one or another has its form open. */
  isAnyChanging: boolean
  /** Its Approve is the one filled button on the screen. */
  isFilled: boolean
  decide: Decide
  trouble: ReactNode
  onEdit: (parts: Part[]) => void
}

export const FINISH_FIRST = "Finish the one you're changing first."

/** One suggestion: what it would change, what is in the way, and what to do with it. */
export function SuggestionCard({ item: { s, parts }, look, today, ctx, approving, panel, isAnyChanging, isFilled, decide, trouble, onEdit }: Props) {
  const { readOnly } = useApp()
  const words = look && suggestionWords(look.changes, look.worked, look.on, today, ctx.newJobs)
  const title = look && words ? headline(look.changes, words) : "This version of the app can't show this one."
  const isChanging = panel.open === s.id
  const mustWait = isAnyChanging && !isChanging && look !== null
  const waits = `waits-${s.id}`
  const isSound = look !== null && look.worked.problems.length === 0
  const isShown = look !== null && words !== null && isAllShown(look.changes, words)
  const reason = plainText(s.reason, 200)
  const press = { at: s.id, ids: [s.id] }
  const decline = (
    <button
      className="button text"
      disabled={readOnly}
      aria-label={look ? `Decline: ${title}` : undefined}
      onClick={() => void decide({ ...press, verb: 'declined', done: look ? `Declined: ${title}.` : 'Declined.' }, () => approving.declineAll([s]))}
    >
      Decline
    </button>
  )
  return (
    <li className="card">
      <h3 tabIndex={-1} data-decide={s.id}>
        {title}
      </h3>
      {look && words && parts && (
        <>
          {reason && (
            <p className="says">
              <span className="hint">{agentName(s.agent)} says</span> “{reason}”
            </p>
          )}
          {isChanging ? (
            <EditSuggestion
              parts={parts}
              suggestionId={s.id}
              ctx={ctx}
              onDone={(changed) => {
                onEdit(changed)
                panel.show(null)
              }}
              onCancel={() => panel.show(null)}
            />
          ) : (
            <Changes look={look} ctx={ctx} parts={parts} doubles={ctx.doubles.get(s.id)} agent={agentName(s.agent)} today={today} onEdit={onEdit} />
          )}
        </>
      )}
      {isSound && !isShown && !isChanging && (
        <p className="warning">
          <Icon name="warning" />
          <span>There is nothing to show for part of this, so it can't be approved.</span>
        </p>
      )}
      {trouble}
      {mustWait && <p id={waits} className="hint">{FINISH_FIRST}</p>}
      {!isChanging && (
        <div className="actions">
          {isSound && isShown && (
            <button
              className={isFilled ? 'button' : 'button outline'}
              disabled={readOnly}
              aria-label={`Approve: ${title}`}
              onClick={() => void decide({ ...press, verb: 'saved', done: `Saved: ${title}.` }, () => approving.approve(s, look.changes, look.worked))}
            >
              Approve
            </button>
          )}
          {look && (
            <button {...panel.opener(s.id)} className="button outline" disabled={readOnly || mustWait} aria-label={`Change it: ${title}`} aria-describedby={mustWait ? waits : undefined}>
              Change it
            </button>
          )}
          {decline}
        </div>
      )}
    </li>
  )
}

interface ChangesProps {
  look: Look
  ctx: Around
  parts: Part[]
  doubles: Map<number, Double> | undefined
  agent: string
  today: string
  onEdit: (parts: Part[]) => void
}

/** Every change with what is wrong with it, and what all of them come to. None is folded away: approving saves them all. */
function Changes({ look, ctx, parts, doubles, agent, today, onEdit }: ChangesProps) {
  const { changes, worked, on } = look
  const words = changeWords(changes, worked, on, today, ctx.newJobs)
  const kept = parts.flatMap((part, at) => (part.out ? [] : [{ part, at }]))
  const isOne = changes.length === 1
  const answer = (at: number, inStart: boolean) => onEdit(parts.map((p, i) => (i === at ? answered(p, inStart) : p)))

  return (
    <>
      {changes.map((change, i) => {
        const { part, at } = kept[i]!
        const { title, facts, quote } = words[i]!
        const double = doubles?.get(i)
        const isPurchase = change.type === 'add_transaction' || change.type === 'give_jobs'
        const inside = (
          <>
            {quote && (
              <p className="says">
                <span className="hint">{part.isMine ? 'In your words' : `In ${agent}'s words`}</span> “{quote}”
              </p>
            )}
            {!isOne && isPurchase ? <p className="hint">{inLine(facts)}</p> : <Facts facts={facts} />}
            {part.isMine && <p className="hint">You changed this.</p>}
            {double && (
              <p>
                <Words said={{ tone: 'note', text: doubleWords(double, today) }} />
              </p>
            )}
            {worked.problems.filter((p) => p.index === i).map((p, n) => (
              <p key={n} className="warning">
                <Icon name="warning" />
                <span>{p.text}</span>
              </p>
            ))}
            {part.asks && <InStart change={change} onAnswer={(inStart) => answer(at, inStart)} />}
          </>
        )
        if (isOne) return <div key={at} className="only">{inside}</div>
        return (
          <div key={at} className="change">
            <h4>{title}</h4>
            {inside}
          </div>
        )
      })}
      <FigureTable title={isOne ? 'If you approve' : 'Altogether'} figures={movedFigures(worked)} />
      {kept.length < parts.length && <p className="hint">You left out {count(parts.length - kept.length, 'other change')}.</p>}
      <WillDo after={worked.after} />
    </>
  )
}

/** Asked only on the day the account starts, the one day it could be either. */
function InStart({ change, onAnswer }: { change: Change; onAnswer: (inStart: boolean) => void }) {
  const { ledger } = useApp().data
  if (change.type !== 'add_transaction') return null
  const { account, isFirstDay } = placeOf(ledger, { ...change, inStart: false })
  if (!account || !isFirstDay) return null
  return (
    <RadioField
      legend={`Was it already in the balance ${account.name} started with?`}
      options={[{ value: 'yes', label: "Yes, so don't count it again" }, { value: 'no', label: 'No, count it' }]}
      value={change.inStart === null ? null : change.inStart ? 'yes' : 'no'}
      onChange={(value) => onAnswer(value === 'yes')}
    />
  )
}
