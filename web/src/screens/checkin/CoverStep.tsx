import { useState } from 'react'
import { formatCents } from '../../../../core/src/money.js'
import { useApp } from '../../lib/app.js'
import { moneyBlocks } from '../../lib/moneyBlocks.js'
import { usePanel } from '../../lib/usePanel.js'
import { CoverJob } from '../../ui/CoverJob.js'
import { Icon } from '../../ui/Icon.js'
import { Panel } from '../../ui/Panel.js'
import { Title } from '../../ui/Title.js'
import { StepActions, type Nav } from './StepActions.js'

/** Each overspent job, and moving money to it from wherever the person chooses. */
export function CoverStep({ nav }: { nav: Nav }) {
  const { data, readOnly, stale } = useApp()
  const { overspent } = moneyBlocks(data.ledger)
  const panel = usePanel<string>()
  const [moved, setMoved] = useState<{ id: string; name: string } | null>(null)
  const left = moved && overspent.find(({ job }) => job.id === moved.id)

  return (
    <>
      <Title>Cover overspending</Title>
      <p className="lead">
        {overspent.length > 0 ? 'It happens. Choose where the money comes from, so that every job tells the truth again.' : 'Nothing is overspent now.'}
      </p>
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
      <ul className="cards">
        {overspent.map(({ job, by }) => {
          const { onClick, ...opener } = panel.opener(job.id)
          return (
            <li key={job.id} className="card">
              <div className="row">
                <span className="warning">
                  <Icon name="warning" />
                  <span>
                    {job.name} is overspent by {formatCents(by)}
                  </span>
                </span>
                <button
                  {...opener}
                  className="button text"
                  aria-label={`Cover ${job.name}`}
                  disabled={readOnly}
                  onClick={() => (setMoved(null), onClick())}
                >
                  Cover it
                </button>
              </div>
              {panel.open === job.id && (
                <Panel title={`Cover ${job.name}`}>
                  <CoverJob job={job} onSaved={() => (setMoved(job), panel.show(null))} onCancel={() => panel.show(null)} />
                </Panel>
              )}
            </li>
          )
        })}
      </ul>
      <StepActions nav={nav} leave={overspent.length > 0 ? 'Leave it for later' : undefined} />
    </>
  )
}
