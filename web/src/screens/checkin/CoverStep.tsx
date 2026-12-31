import { useEffect, useState } from 'react'
import { formatCents } from '../../../../core/src/money.js'
import type { Job } from '../../../../core/src/types.js'
import { updateJob } from '../../../../data/writes.js'
import { useApp } from '../../lib/app.js'
import { moneyBlocks } from '../../lib/moneyBlocks.js'
import { usePanel } from '../../lib/usePanel.js'
import { useSave } from '../../lib/useSave.js'
import { CoverJob } from '../../ui/CoverJob.js'
import { SaveError } from '../../ui/Form.js'
import { Icon } from '../../ui/Icon.js'
import { Notices } from '../../ui/Notices.js'
import { Panel } from '../../ui/Panel.js'
import { Title } from '../../ui/Title.js'
import { StepActions, type Nav } from './StepActions.js'

/** Each overspent job, and moving money to it from wherever the person chooses. */
export function CoverStep({ nav }: { nav: Nav }) {
  const { data, readOnly, stale } = useApp()
  const { overspent } = moneyBlocks(data.ledger)
  const panel = usePanel<string>()
  const [moved, setMoved] = useState<{ id: string; name: string } | null>(null)
  const [back, setBack] = useState<string | null>(null)
  const { id: coverId } = panel.opener(back ?? '')
  useEffect(() => {
    // Its own button has gone, and the way to cover it is there instead.
    if (back === null || readOnly) return
    document.getElementById(coverId)?.focus()
    setBack(null)
  }, [back, readOnly, coverId])
  const left = moved && overspent.find(({ job }) => job.id === moved.id)

  return (
    <>
      <Title>Cover overspending</Title>
      <p className="lead">
        {overspent.length > 0 ? 'It happens. Choose where the money comes from, so that every job tells the truth again.' : 'Nothing is overspent now.'}
      </p>
      <Notices />
      <p role="status" className={`words ${left ? 'plain' : 'good'}`}>
        {moved && (
          <>
            {!left && <Icon name="check" />}
            <span>
              {stale || !left ? `Money moved to ${moved.name}.` : `Money moved. ${moved.name} is still overspent by ${formatCents(left.by)}.`}
            </span>
          </>
        )}
      </p>
      {overspent.length > 0 && (
        <ul className="card rows stacked">
          {overspent.map(({ job, by }) => {
            const { onClick, ...opener } = panel.opener(job.id)
            return (
              <li key={job.id}>
                <div className="row">
                  <span className="warning">
                    <Icon name="warning" />
                    <span>
                      {job.name} is overspent by {formatCents(by)}
                    </span>
                  </span>
                  {!job.archived && (
                    <button
                      {...opener}
                      className="button text"
                      aria-label={`Cover it: ${job.name}`}
                      disabled={readOnly}
                      onClick={() => (setMoved(null), onClick())}
                    >
                      Cover it
                    </button>
                  )}
                </div>
                {job.archived && <Archived job={job} onBack={() => (setMoved(null), setBack(job.id))} />}
                {panel.open === job.id && (
                  <Panel inset title={`Cover ${job.name}`}>
                    <CoverJob job={job} onSaved={() => (setMoved(job), panel.show(null))} onCancel={() => panel.show(null)} />
                  </Panel>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <StepActions nav={nav} leave={overspent.length > 0 ? 'Leave it for later' : undefined} quiet={overspent.some(({ job }) => job.id === panel.open)} />
    </>
  )
}

/** An archived job can't be given money. Something added since can still leave it overspent, so it can come back from here. */
function Archived({ job, onBack }: { job: Job; onBack: () => void }) {
  const { db, today, readOnly } = useApp()
  const save = useSave()
  const bringBack = () => save.run({ set: () => updateJob(db, job.id, { archived: false }, { today }) }).then((saved) => saved && onBack())
  return (
    <>
      <p className="hint">It's archived, so bring it back to cover it.</p>
      <SaveError save={save} />
      <div className="actions">
        <button type="button" className="button outline" aria-label={`Bring it back: ${job.name}`} disabled={readOnly} onClick={() => void bringBack()}>
          Bring it back
        </button>
      </div>
    </>
  )
}
