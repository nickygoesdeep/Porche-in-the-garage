import { useState } from 'react'
import { bankNameOf, ruleFor } from '../../../core/src/review.js'
import type { Ledger, Txn } from '../../../core/src/types.js'
import type { ChangeView, Done } from '../lib/activityView.js'
import { useApp } from '../lib/app.js'
import { nameOf, otherHalf } from '../lib/txnWords.js'
import { usePanel } from '../lib/usePanel.js'
import { goOn } from '../lib/useRoute.js'
import { BackLink } from '../ui/BackLink.js'
import { DidDo } from '../ui/EffectList.js'
import { Notices } from '../ui/Notices.js'
import { Paid } from '../ui/Paid.js'
import { Panel } from '../ui/Panel.js'
import { RuleOffer } from '../ui/RuleOffer.js'
import { Title } from '../ui/Title.js'
import { ToCheckLink } from '../ui/ToCheckLink.js'
import { TransferForm } from '../ui/TransferForm.js'
import { TxnForm } from '../ui/TxnForm.js'
import { DeleteTxn } from './activity/DeleteTxn.js'
import { MakeTransfer } from './activity/MakeTransfer.js'
import { SeparateTransfer } from './activity/SeparateTransfer.js'
import { TxnFacts } from './activity/TxnFacts.js'

/** One transaction, and everything that can be done with it. */
export function TxnPage({ txnId, onView }: { txnId: string; onView: ChangeView }) {
  const txn = useApp().data.ledger.txns.find((t) => t.id === txnId)
  const onDeleted = (before: Ledger) => {
    onView((v) => ({ ...v, done: { text: 'Deleted.', before } }))
    goOn(`/activity/${txnId}`, '/activity')
  }
  return (
    <div className="column narrow">
      <BackLink to="/activity">Activity</BackLink>
      {txn ? (
        <TxnDetails key={txn.id} txn={txn} onDeleted={onDeleted} />
      ) : (
        <>
          <Title>That isn't here</Title>
          <p className="lead">It may have been deleted, or its import undone.</p>
          <Notices />
        </>
      )}
    </div>
  )
}

/** The one job a purchase from a known merchant has now, if it had another or none. */
function changedJob(before: Txn, now: Txn): string | null {
  const [only, ...rest] = now.splits
  if (!only || only.jobId === null || rest.length > 0 || now.amount >= 0 || bankNameOf(now) === '' || now.transferId !== null) return null
  return before.splits.some((s) => s.jobId === only.jobId) ? null : only.jobId
}

type Name = 'edit' | 'delete' | 'move' | 'separate'

function TxnDetails({ txn, onDeleted }: { txn: Txn; onDeleted: (before: Ledger) => void }) {
  const { data, readOnly } = useApp()
  const { ledger, rules } = data
  const panel = usePanel<Name>()
  const [done, setDone] = useState<Done | null>(null)
  const [answered, setAnswered] = useState(false)
  const other = otherHalf(ledger, txn)
  const pair: [Txn, Txn] | null = other ? (txn.amount < 0 ? [txn, other] : [other, txn]) : null
  const canMove = !pair && !txn.adjustment && ledger.accounts.some((a) => a.id !== txn.accountId && !a.archived)

  // Worded from the figures now, so only once they are up to date.
  const before = done?.before.txns.find((t) => t.id === txn.id)
  const newJob = before && !answered ? changedJob(before, txn) : null
  const offer = newJob !== null && ruleFor(rules, bankNameOf(txn))?.jobId !== newJob ? newJob : null

  const close = () => panel.show(null)
  const opener = (name: Name) => {
    const { onClick, ...props } = panel.opener(name)
    const open = () => {
      setDone(null)
      setAnswered(false)
      onClick()
    }
    // While it is being edited nothing else can be asked, so that nothing typed is lost.
    return { ...props, className: 'button outline', disabled: readOnly || panel.open === 'edit', onClick: open }
  }
  const answer = (made: boolean) => {
    setAnswered(true)
    if (made) setDone({ text: 'From now on, their imports start with this job. The rule is listed under Activity.', before: ledger })
    document.querySelector('h1')?.focus()
  }
  const saved = (text: string) => (before: Ledger) => {
    setDone({ text, before })
    close()
  }
  const openers = (
    <div className="job-actions txn-actions">
      {!txn.adjustment && panel.open !== 'edit' && <button {...opener('edit')}>Edit</button>}
      <button {...opener('delete')}>Delete</button>
      {canMove && <button {...opener('move')} className="button outline whole">It's a move between my accounts</button>}
      {pair && <button {...opener('separate')} className="button outline whole">It's not a transfer</button>}
    </div>
  )
  return (
    <>
      <Title>{nameOf(txn)}</Title>
      <Notices />
      <DidDo done={done} />
      {offer && <RuleOffer txn={txn} jobId={offer} onDone={answer} />}
      {panel.open === 'edit' ? (
        <>
          <Panel title="Edit">
            {pair ? <TransferForm seen={pair} onSaved={saved('Saved.')} onCancel={close} /> : <TxnForm txn={txn} onSaved={saved('Saved.')} onCancel={close} />}
          </Panel>
          {openers}
        </>
      ) : (
        <section className="card" aria-label="Details">
          <p className="figure">
            <Paid cents={txn.amount} strong />
          </p>
          <TxnFacts txn={txn} />
          {openers}
          {panel.open === 'move' && (
            <Panel inset title="A move between your accounts">
              <MakeTransfer txn={txn} onSaved={saved('Saved as one transfer.')} onCancel={close} />
            </Panel>
          )}
          {panel.open === 'separate' && pair && (
            <Panel inset title="Not a transfer">
              <SeparateTransfer pair={pair} onSaved={saved('They are two separate transactions now.')} onCancel={close} />
            </Panel>
          )}
          {panel.open === 'delete' && (
            <Panel inset title="Delete">
              <DeleteTxn txn={txn} pair={pair} onDeleted={onDeleted} onCancel={close} />
            </Panel>
          )}
        </section>
      )}
      <ToCheckLink />
    </>
  )
}
